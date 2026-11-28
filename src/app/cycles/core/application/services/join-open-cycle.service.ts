import { DomainError } from '@vendor/domain';
import type { ParticipantDirectory } from '@app/participants';
import { CycleGate } from '../ports/cycle-gate.port';
import { CycleRepository } from '../ports/cycle-repository.port';
import { ProvisionCycleService } from './provision-cycle.service';

/**
 * Fait entrer un participant actif dans le cycle ouvert sans attendre la
 * prochaine clôture (après une inscription ou une réactivation). Sous le verrou
 * partagé du cycle ouvert, comme un paiement : la bascule de clôture attend la
 * fin. Le cycle suivant, s'il est déjà préparé, reçoit aussi son solde.
 * Peut être rejoué.
 */
export class JoinOpenCycleService {
  constructor(
    private readonly cycles: CycleRepository,
    private readonly gate: CycleGate,
    private readonly participants: ParticipantDirectory,
    private readonly provision: ProvisionCycleService,
  ) {}

  async execute(code: string): Promise<{ cycle: number; joined: boolean }> {
    const p = await this.participants.findByCode(code);
    if (!p) throw new DomainError('NOT_FOUND', `participant ${code} not found`);
    return this.gate.withCycle('OPEN', ['OPEN'], async (cycle) => {
      if (!p.canSend()) return { cycle: cycle.seq, joined: false };
      const joined = await this.provision.provisionParticipant(cycle, p);
      const next = await this.cycles.findPending();
      if (next) await this.provision.provisionParticipant(next, p);
      return { cycle: cycle.seq, joined };
    });
  }
}
