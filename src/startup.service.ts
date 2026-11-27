import { Inject, Injectable, Logger } from '@nestjs/common';
import { EnsureOpenCycleService } from '@app/cycles';
import {
  PARTICIPANT_DIRECTORY,
  ParticipantDirectory,
  seedParticipants,
} from '@app/participants';

@Injectable()
export class StartupService {
  private readonly logger = new Logger('startup');

  constructor(
    @Inject(PARTICIPANT_DIRECTORY)
    private readonly participants: ParticipantDirectory,
    @Inject(EnsureOpenCycleService)
    private readonly ensureOpenCycle: EnsureOpenCycleService,
  ) {}

  /** Amorce les participants fictifs et garantit un cycle ouvert (idempotent, sûr en cas de redémarrage). */
  async bootstrapApi(): Promise<void> {
    const created = await seedParticipants(this.participants);
    const cycle = await this.ensureOpenCycle.execute();
    this.logger.log({ seeded: created, cycle: cycle.seq }, 'startup.ready');
  }
}
