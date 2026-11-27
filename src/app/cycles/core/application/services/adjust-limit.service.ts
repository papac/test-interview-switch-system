import type { ParticipantDirectory } from '@app/participants';
import { DomainError } from '@vendor/domain';
import { LedgerPort, LoggerPort } from '@vendor/domain/ports';
import { ledgerRefs } from '../../domain/ledger-references';
import { CycleGate } from '../ports/cycle-gate.port';
import { CycleRepository } from '../ports/cycle-repository.port';

/**
 * Change la limite d'un participant pendant le cycle. Le changement passe par
 * une écriture dans Blnk (jamais une simple mise à jour), sous le verrou
 * partagé du cycle ouvert. La nouvelle limite vaut aussi pour les cycles
 * suivants. Si on baisse la limite sous ce que le participant doit déjà, son
 * solde devient négatif : ses paiements sortants sont refusés jusqu'à ce que
 * des paiements reçus le ramènent dans la limite.
 */
export class AdjustLimitService {
  constructor(
    private readonly cycles: CycleRepository,
    private readonly gate: CycleGate,
    private readonly ledger: LedgerPort,
    private readonly participants: ParticipantDirectory,
    private readonly logger: LoggerPort,
  ) {}

  async execute(input: {
    code: string;
    newLimit: bigint;
  }): Promise<{ cycleSeq: number; limit: bigint }> {
    const p = await this.participants.findByCode(input.code);
    if (!p)
      throw new DomainError('NOT_FOUND', `participant ${input.code} not found`);
    p.changeLimit(input.newLimit);

    const cycleSeq = await this.gate.withCycle(
      'OPEN',
      ['OPEN'],
      async (cycle) => {
        const balance = await this.cycles.balanceOf(cycle.id, p.id, 'update');
        if (balance) {
          const delta = input.newLimit - balance.grantedLimit;
          if (delta !== 0n) {
            const n = balance.limitAdjustments + 1;
            const out = await this.ledger.transfer({
              reference: ledgerRefs.limitAdjust(cycle.id, p.code, n),
              amount: delta > 0n ? delta : -delta,
              source:
                delta > 0n ? ledgerRefs.LIMITS_ACCOUNT : balance.blnkBalanceId,
              destination:
                delta > 0n ? balance.blnkBalanceId : ledgerRefs.LIMITS_ACCOUNT,
              allowOverdraft: true,
              metadata: {
                kind: 'limit-adjustment',
                cycle: cycle.id,
                participant: p.code,
              },
            });
            // La ligne est verrouillée, donc une référence déjà utilisée vient
            // forcément d'une tentative précédente : Blnk a écrit, mais notre
            // transaction a échoué. L'écriture existe déjà, on l'enregistre.
            if (out.kind === 'INSUFFICIENT_FUNDS')
              throw new Error('limit adjustment refused by ledger');
            if (out.kind === 'DUPLICATE')
              this.logger.warn('participant.limit_adjustment_replayed', {
                participant: p.code,
                n,
              });
            await this.cycles.saveBalance({
              ...balance,
              grantedLimit: input.newLimit,
              limitAdjustments: n,
            });
          }
        }
        await this.participants.save(p);
        return cycle.seq;
      },
    );
    this.logger.info('participant.limit_changed', {
      participant: p.code,
      limit: input.newLimit.toString(),
    });
    return { cycleSeq, limit: input.newLimit };
  }
}
