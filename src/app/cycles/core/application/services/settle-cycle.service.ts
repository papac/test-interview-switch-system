import type { Outbox } from '@app/notifications';
import { Clock, DomainError } from '@vendor/domain';
import {
  LedgerPort,
  LoggerPort,
  TransactionRunner,
} from '@vendor/domain/ports';
import { Cycle } from '../../domain/entities/cycle.entity';
import { ledgerRefs } from '../../domain/ledger-references';
import { CycleRepository } from '../ports/cycle-repository.port';
import { PaymentsOfCycle } from '../ports/payments-of-cycle.port';

/**
 * Écritures de compensation (design §8.3, étape 6), déclenchées quand l'agent de règlement confirme
 * l'échange réel des fonds (simulé par un opérateur ops-settlement) : chaque solde de cycle revient à zéro
 * contre le compte de règlement du cycle, qui revient lui-même à zéro. Rejouable : un solde déjà à zéro est ignoré.
 */
export class SettleCycleService {
  constructor(
    private readonly cycles: CycleRepository,
    private readonly ledger: LedgerPort,
    private readonly payments: PaymentsOfCycle,
    private readonly outbox: Outbox,
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly logger: LoggerPort,
  ) {}

  async execute(cycleId: string): Promise<Cycle> {
    const cycle = await this.cycles.findById(cycleId);
    if (!cycle)
      throw new DomainError('NOT_FOUND', `cycle ${cycleId} not found`);
    if (cycle.status !== 'CLOSED')
      throw new DomainError(
        'INVALID_TRANSITION',
        `cycle ${cycle.seq} is ${cycle.status}, expected CLOSED`,
      );
    this.logger.bindContext({ cycle: String(cycle.seq) });
    const balances = await this.cycles.balancesOf(cycle.id);
    const settlement = ledgerRefs.settlementAccount(cycle.id);

    for (const b of balances) {
      const net = await this.ledger.getBalance(b.blnkBalanceId);
      if (net === 0n) continue;
      await this.ledger.transfer({
        reference: ledgerRefs.settle(cycle.id, b.participantCode),
        amount: net > 0n ? net : -net,
        source: net > 0n ? b.blnkBalanceId : settlement,
        destination: net > 0n ? settlement : b.blnkBalanceId,
        allowOverdraft: true,
        metadata: {
          kind: 'settlement',
          cycle: cycle.id,
          participant: b.participantCode,
        },
      });
    }
    for (const b of balances) {
      const left = await this.ledger.getBalance(b.blnkBalanceId);
      if (left !== 0n) {
        this.logger.warn('cycle.settlement_mismatch', {
          participant: b.participantCode,
          left: left.toString(),
        });
        throw new DomainError(
          'INVALID_TRANSITION',
          `cycle ${cycle.seq}: ${b.participantCode} balance is ${left} after settlement`,
        );
      }
    }
    await this.runner.run(async () => {
      cycle.settle(this.clock.now());
      await this.cycles.save(cycle);
      await this.payments.markSettled(cycle.id);
      await this.outbox.enqueue(
        balances.map((b) => ({
          participantId: b.participantId,
          type: 'cycle.settled' as const,
          payload: {
            cycleId: cycle.id,
            cycleSeq: cycle.seq,
            settledAt: cycle.settledAt!.toISOString(),
          },
        })),
      );
    });
    this.logger.info('cycle.settled', { participants: balances.length });
    return cycle;
  }
}
