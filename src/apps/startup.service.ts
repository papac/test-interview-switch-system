import { Inject, Injectable, Logger } from '@nestjs/common';
import { EnsureOpenCycleUseCase } from '../features/cycles';
import { PARTICIPANT_DIRECTORY, ParticipantDirectory, seedParticipants } from '../features/participants';

@Injectable()
export class StartupService {
  private readonly logger = new Logger('startup');

  constructor(
    @Inject(PARTICIPANT_DIRECTORY) private readonly participants: ParticipantDirectory,
    @Inject(EnsureOpenCycleUseCase) private readonly ensureOpenCycle: EnsureOpenCycleUseCase,
  ) {}

  /** Amorce les participants fictifs et garantit un cycle ouvert (idempotent, sûr en cas de redémarrage). */
  async bootstrapApi(): Promise<void> {
    const created = await seedParticipants(this.participants);
    const cycle = await this.ensureOpenCycle.execute();
    this.logger.log({ seeded: created, cycle: cycle.seq }, 'startup.ready');
  }
}
