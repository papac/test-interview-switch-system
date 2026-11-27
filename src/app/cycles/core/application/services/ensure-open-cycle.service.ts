import { Clock } from '@vendor/domain';
import { Cycle } from '../../domain/entities/cycle.entity';
import { CycleRepository } from '../ports/cycle-repository.port';
import { ProvisionCycleService } from './provision-cycle.service';

/** Au démarrage : s'assure qu'un cycle est ouvert aux paiements. */
export class EnsureOpenCycleService {
  constructor(
    private readonly cycles: CycleRepository,
    private readonly provision: ProvisionCycleService,
    private readonly clock: Clock,
  ) {}

  async execute(): Promise<Cycle> {
    const open = await this.cycles.findOpen();
    if (open) return open;
    const closing = await this.cycles.findClosing();
    if (closing)
      throw new Error(
        `cycle ${closing.seq} is CLOSING without an open successor`,
      );
    const cycle = await this.provision.execute();
    cycle.open(this.clock.now());
    try {
      await this.cycles.save(cycle);
    } catch (e) {
      const winner = await this.cycles.findOpen();
      if (winner) return winner;
      throw e;
    }
    return cycle;
  }
}
