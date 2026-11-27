import type { ParticipantDirectory } from '@app/participants';
import { DomainError } from '@vendor/domain';
import { LedgerPort, LoggerPort } from '@vendor/domain/ports';
import { ledgerRefs } from '../../domain/ledger-references';
import { CycleGate } from '../ports/cycle-gate.port';
import { CycleRepository } from '../ports/cycle-repository.port';

/**
 * Changement de limite d'exposition en cours de cycle : écriture d'ajustement dans Blnk (jamais une mise à jour
 * silencieuse), sous le verrou partagé du cycle ouvert. La nouvelle limite devient aussi celle des cycles suivants.
 * Une baisse sous l'exposition actuelle rend le solde de cycle négatif : tout paiement sortant est refusé
 * jusqu'à ce que des paiements reçus ramènent la position dans la limite.
 */
export class AdjustLimitService {
  constructor(
    private readonly cycles: CycleRepository,
    private readonly gate: CycleGate,
    private readonly ledger: LedgerPort,
    private readonly participants: ParticipantDirectory,
    private readonly logger: LoggerPort,
  ) {}

  async execute(input: { code: string; newLimit: bigint }): Promise<{ cycleSeq: number; limit: bigint }> {
    const p = await this.participants.findByCode(input.code);
    if (!p) throw new DomainError('NOT_FOUND', `participant ${input.code} not found`);
    p.changeLimit(input.newLimit);

    const cycleSeq = await this.gate.withCycle('OPEN', ['OPEN'], async (cycle) => {
      const balance = await this.cycles.balanceOf(cycle.id, p.id);
      if (balance) {
        const delta = input.newLimit - balance.grantedLimit;
        if (delta !== 0n) {
          const n = balance.limitAdjustments + 1;
          await this.ledger.transfer({
            reference: ledgerRefs.limitAdjust(cycle.id, p.code, n),
            amount: delta > 0n ? delta : -delta,
            source: delta > 0n ? ledgerRefs.LIMITS_ACCOUNT : balance.blnkBalanceId,
            destination: delta > 0n ? balance.blnkBalanceId : ledgerRefs.LIMITS_ACCOUNT,
            allowOverdraft: true,
            metadata: { kind: 'limit-adjustment', cycle: cycle.id, participant: p.code },
          });
          await this.cycles.saveBalance({ ...balance, grantedLimit: input.newLimit, limitAdjustments: n });
        }
      }
      await this.participants.save(p);
      return cycle.seq;
    });
    this.logger.info('participant.limit_changed', { participant: p.code, limit: input.newLimit.toString() });
    return { cycleSeq, limit: input.newLimit };
  }
}
