import { Clock, newId } from '@vendor/domain';
import { LedgerPort } from '@vendor/domain/ports';
import type { Participant, ParticipantDirectory } from '@app/participants';
import { Cycle } from '../../domain/entities/cycle.entity';
import { CycleRepository } from '../ports/cycle-repository.port';
import { ledgerRefs } from '../../domain/ledger-references';

/**
 * Prépare le cycle suivant (PENDING). Pour chaque participant actif : un solde
 * dans Blnk, crédité de sa limite par une écriture depuis @limits (ligne de
 * crédit, voir ADR-002). Peut reprendre après une panne : la ligne
 * cycle_balances est enregistrée avant l'écriture, et l'écriture a une
 * référence fixe.
 */
export class ProvisionCycleService {
  constructor(
    private readonly cycles: CycleRepository,
    private readonly participants: ParticipantDirectory,
    private readonly ledger: LedgerPort,
    private readonly clock: Clock,
    private readonly ledgerName: string,
  ) {}

  async execute(): Promise<Cycle> {
    let cycle = await this.cycles.findPending();
    if (!cycle) {
      cycle = Cycle.create(newId(), await this.cycles.nextSeq());
      await this.cycles.save(cycle);
    }
    const ledgerId = await this.ledger.ensureLedger(this.ledgerName);
    for (const p of await this.participants.listActive())
      await this.provisionParticipant(cycle, p, ledgerId);
    return cycle;
  }

  /**
   * Solde d'un participant dans un cycle, crédité de sa limite. Peut être
   * rejoué : renvoie false si le solde existait déjà.
   */
  async provisionParticipant(
    cycle: Cycle,
    p: Participant,
    ledgerId?: string,
  ): Promise<boolean> {
    let balance = await this.cycles.balanceOf(cycle.id, p.id);
    const created = !balance;
    if (!balance) {
      const blnkBalanceId = await this.ledger.createBalance(
        ledgerId ?? (await this.ledger.ensureLedger(this.ledgerName)),
        { participant: p.code, cycle: cycle.id, cycle_seq: String(cycle.seq) },
      );
      await this.cycles.saveBalance({
        cycleId: cycle.id,
        participantId: p.id,
        participantCode: p.code,
        blnkBalanceId,
        grantedLimit: p.exposureLimit,
        limitAdjustments: 0,
      });
      // Un autre appel en parallèle a pu enregistrer son solde avant nous :
      // on crédite le solde qui a été enregistré.
      balance = (await this.cycles.balanceOf(cycle.id, p.id))!;
    }
    const out = await this.ledger.transfer({
      reference: ledgerRefs.limitGrant(cycle.id, p.code),
      amount: balance.grantedLimit,
      source: ledgerRefs.LIMITS_ACCOUNT,
      destination: balance.blnkBalanceId,
      allowOverdraft: true,
      metadata: { kind: 'limit-grant', cycle: cycle.id, participant: p.code },
    });
    if (out.kind === 'INSUFFICIENT_FUNDS')
      throw new Error('limit grant refused by ledger');
    return created;
  }
}
