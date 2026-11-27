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

  /**
   * Crée les participants de démo s'ils manquent et s'assure qu'un cycle est
   * ouvert. Peut être relancé sans risque.
   */
  async bootstrapApi(): Promise<void> {
    const created = await seedParticipants(this.participants);
    const cycle = await this.ensureOpenCycle.execute();
    this.logger.log({ seeded: created, cycle: cycle.seq }, 'startup.ready');
  }
}
