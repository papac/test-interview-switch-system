import { createHash } from 'node:crypto';
import type { NewEvent, Outbox } from '@app/notifications';
import { Clock, DomainError } from '@vendor/domain';
import {
  FeatureFlags,
  LedgerPort,
  LoggerPort,
  TransactionRunner,
} from '@vendor/domain/ports';
import { Cycle } from '../../domain/entities/cycle.entity';
import { ledgerRefs } from '../../domain/ledger-references';
import { assertZeroSum } from '../../domain/services/netting';
import { CloseLock, NO_CLOSE_LOCK } from '../ports/close-lock.port';
import { CycleGate } from '../ports/cycle-gate.port';
import { CycleBalance, CycleRepository } from '../ports/cycle-repository.port';
import { PaymentsOfCycle } from '../ports/payments-of-cycle.port';
import { SettlementFileStore } from '../ports/settlement-file-store.port';
import { ProvisionCycleService } from './provision-cycle.service';
import {
  buildSettlementFile,
  buildUsdcInstruction,
  NetPosition,
} from './settlement-file';

const ORPHAN_WAIT_MS = 60_000;

/**
 * Clôture un cycle pendant que les paiements continuent d'arriver. Chaque étape
 * peut être rejouée sans rien écrire en double, et `closing_step` est
 * enregistré après chacune :
 * 1. bascule : le cycle passe en CLOSING et le suivant s'ouvre (verrou
 *    exclusif) ;
 * 2. on termine les paiements restés en attente ;
 * 3. on reprend les limites accordées ;
 * 4. on vérifie que Blnk correspond aux paiements (arrêt sinon) ;
 * 5. fichier de règlement, cycle CLOSED, paiements CLEARED, événements.
 */
export class CloseCycleService {
  constructor(
    private readonly cycles: CycleRepository,
    private readonly gate: CycleGate,
    private readonly provision: ProvisionCycleService,
    private readonly ledger: LedgerPort,
    private readonly payments: PaymentsOfCycle,
    private readonly outbox: Outbox,
    private readonly flags: FeatureFlags,
    private readonly files: SettlementFileStore,
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly logger: LoggerPort,
    private readonly usdcRate: number,
    private readonly orphanPauseMs = 1_000,
    private readonly closeLock: CloseLock = NO_CLOSE_LOCK,
  ) {}

  /**
   * Une seule clôture à la fois. Si un cycle est resté en CLOSING (processus
   * tué, étape en échec), on le termine d'abord, que la demande vienne d'un
   * opérateur ou du planificateur. Un cycle ne reste donc jamais bloqué jusqu'à
   * la clôture suivante.
   */
  execute(input: {
    trigger: 'SCHEDULE' | 'OPERATOR';
    actorId?: string;
  }): Promise<Cycle> {
    return this.closeLock.withCloseLock(() => this.closeOrResume(input));
  }

  private async closeOrResume(input: {
    trigger: 'SCHEDULE' | 'OPERATOR';
    actorId?: string;
  }): Promise<Cycle> {
    const closing = await this.cycles.findClosing();
    if (closing) {
      this.logger.info('cycle.close_resuming', {
        trigger: input.trigger,
        actor: input.actorId,
        step: closing.closingStep,
      });
      return this.resume(closing);
    }
    const open = await this.cycles.findOpen();
    if (!open) throw new DomainError('CYCLE_CLOSED', 'no open cycle');
    this.logger.bindContext({ cycle: String(open.seq) });
    this.logger.info('cycle.close_started', {
      trigger: input.trigger,
      actor: input.actorId,
    });

    await this.provision.execute();
    await this.gate.withExclusiveCycle(open.id, async (n) => {
      if (n.status !== 'OPEN')
        throw new DomainError('CYCLE_CLOSED', `cycle ${n.seq} is ${n.status}`);
      const next = (await this.cycles.findPending())!;
      const now = this.clock.now();
      n.startClosing(now);
      n.markStep('SWITCHED');
      await this.cycles.save(n);
      next.open(now);
      await this.cycles.save(next);
      this.logger.info('cycle.switched', { closing: n.seq, opened: next.seq });
    });
    return this.resume((await this.cycles.findById(open.id))!);
  }

  /**
   * Au démarrage de switch-cycles : termine une clôture interrompue, sans
   * jamais en commencer une nouvelle.
   */
  resumeIfClosing(): Promise<Cycle | null> {
    return this.closeLock.withCloseLock(async () => {
      const closing = await this.cycles.findClosing();
      return closing ? this.resume(closing) : null;
    });
  }

  /**
   * Reprend une clôture interrompue juste après la dernière étape enregistrée.
   */
  async resume(cycle: Cycle): Promise<Cycle> {
    this.logger.bindContext({ cycle: String(cycle.seq) });
    const balances = await this.cycles.balancesOf(cycle.id);

    if (!cycle.hasPassed('ORPHANS_RESOLVED')) {
      const deadline = Date.now() + ORPHAN_WAIT_MS;
      let remaining = await this.payments.resolvePending(cycle.id);
      while (remaining > 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, this.orphanPauseMs));
        remaining = await this.payments.resolvePending(cycle.id);
      }
      if (remaining > 0) {
        this.logger.warn('cycle.orphans_unresolved', { remaining });
        throw new DomainError(
          'INVALID_TRANSITION',
          `${remaining} payments still pending in cycle ${cycle.seq}`,
        );
      }
      await this.step(cycle, 'ORPHANS_RESOLVED');
    }

    if (!cycle.hasPassed('LIMITS_RELEASED')) {
      for (const b of balances) {
        await this.ledger.transfer({
          reference: ledgerRefs.limitRelease(cycle.id, b.participantCode),
          amount: b.grantedLimit,
          source: b.blnkBalanceId,
          destination: ledgerRefs.LIMITS_ACCOUNT,
          allowOverdraft: true,
          metadata: {
            kind: 'limit-release',
            cycle: cycle.id,
            participant: b.participantCode,
          },
        });
      }
      await this.step(cycle, 'LIMITS_RELEASED');
    }

    const positions = await this.ledgerPositions(balances);
    if (!cycle.hasPassed('RECONCILED')) {
      await this.reconcile(cycle, balances, positions);
      await this.step(cycle, 'RECONCILED');
    }

    if (!cycle.hasPassed('FILE_EMITTED')) {
      const closedAt = this.clock.now();
      const net: NetPosition[] = balances.map((b) => ({
        participantCode: b.participantCode,
        net: positions.get(b.participantId)!,
      }));
      const file = buildSettlementFile(
        { id: cycle.id, seq: cycle.seq, closedAt },
        net,
      );
      await this.files.save(cycle.id, 'JSON', file.json, file.sha256);
      await this.files.save(
        cycle.id,
        'CSV',
        file.csv,
        createHash('sha256').update(file.csv).digest('hex'),
      );
      const usdc = net.filter((p) =>
        this.flags.isEnabled('settlement.usdc', {
          participantCode: p.participantCode,
        }),
      );
      if (usdc.length) {
        const instruction = buildUsdcInstruction(
          { id: cycle.id, seq: cycle.seq },
          usdc,
          this.usdcRate,
        );
        await this.files.save(
          cycle.id,
          'USDC_INSTRUCTION',
          instruction,
          createHash('sha256').update(instruction).digest('hex'),
        );
      }
      const emitted = await this.runner.run(async () => {
        const current = await this.cycles.findById(cycle.id);
        if (current?.status !== 'CLOSING') return false;
        cycle.markStep('FILE_EMITTED');
        cycle.close(closedAt);
        await this.cycles.save(cycle);
        await this.payments.markCleared(cycle.id);
        await this.outbox.enqueue(
          this.closedEvents(cycle, balances, positions, file.sha256),
        );
        return true;
      });
      if (!emitted) return (await this.cycles.findById(cycle.id))!;
      this.logger.info('cycle.closed', {
        sha256: file.sha256,
        participants: balances.length,
      });
    }
    return cycle;
  }

  private async step(
    cycle: Cycle,
    step: Parameters<Cycle['markStep']>[0],
  ): Promise<void> {
    cycle.markStep(step);
    await this.cycles.save(cycle);
    this.logger.info('cycle.step', { step });
  }

  /**
   * Après la reprise des limites, le solde Blnk de chaque participant doit être
   * égal à sa position nette.
   */
  private async ledgerPositions(
    balances: CycleBalance[],
  ): Promise<Map<string, bigint>> {
    const positions = new Map<string, bigint>();
    for (const b of balances)
      positions.set(
        b.participantId,
        await this.ledger.getBalance(b.blnkBalanceId),
      );
    return positions;
  }

  private async reconcile(
    cycle: Cycle,
    balances: CycleBalance[],
    ledger: Map<string, bigint>,
  ): Promise<void> {
    const fromPayments = await this.payments.netPositions(cycle.id);
    const mismatches = balances
      .map((b) => ({
        participant: b.participantCode,
        ledger: ledger.get(b.participantId) ?? 0n,
        payments: fromPayments.get(b.participantId) ?? 0n,
      }))
      .filter((m) => m.ledger !== m.payments);
    let zeroSum = true;
    try {
      assertZeroSum(ledger);
    } catch {
      zeroSum = false;
    }
    if (mismatches.length || !zeroSum) {
      this.logger.warn('cycle.reconciliation_failed', {
        zero_sum: zeroSum,
        mismatches: mismatches.map((m) => ({
          ...m,
          ledger: m.ledger.toString(),
          payments: m.payments.toString(),
        })),
      });
      throw new DomainError(
        'INVALID_TRANSITION',
        `cycle ${cycle.seq}: ledger positions do not match payments`,
      );
    }
  }

  private closedEvents(
    cycle: Cycle,
    balances: CycleBalance[],
    positions: Map<string, bigint>,
    sha256: string,
  ): NewEvent[] {
    return balances.flatMap((b) => {
      const net = positions.get(b.participantId)!;
      const base = {
        cycleId: cycle.id,
        cycleSeq: cycle.seq,
        closedAt: cycle.closedAt!.toISOString(),
      };
      return [
        {
          participantId: b.participantId,
          type: 'cycle.closed' as const,
          payload: { ...base, settlementFileSha256: sha256 },
        },
        {
          participantId: b.participantId,
          type: 'settlement.position' as const,
          payload: {
            ...base,
            participant: b.participantCode,
            net: net.toString(),
            direction: net < 0n ? 'PAY' : net > 0n ? 'RECEIVE' : 'NONE',
            currency: 'XOF',
          },
        },
      ];
    });
  }
}
