import { Clock } from '../../../shared/kernel';
import { Cycle } from '../domain/cycle';
import { CycleRepository } from './cycle-repository.port';
import { ProvisionCycleUseCase } from './provision-cycle.use-case';

/** Au démarrage : garantit qu'un cycle est ouvert aux paiements. */
export class EnsureOpenCycleUseCase {
  constructor(
    private readonly cycles: CycleRepository,
    private readonly provision: ProvisionCycleUseCase,
    private readonly clock: Clock,
  ) {}

  async execute(): Promise<Cycle> {
    const open = await this.cycles.findOpen();
    if (open) return open;
    const closing = await this.cycles.findClosing();
    if (closing) throw new Error(`cycle ${closing.seq} is CLOSING without an open successor`);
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
