import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { APP_CONFIG, AppConfig } from '@vendor/infrastructure/config/config';
import { CloseCycleService } from '../../core/application/services/close-cycle.service';

/**
 * Processus switch-cycles : au démarrage, termine une clôture interrompue, puis
 * clôture selon CYCLE_CLOSE_CRON (heure UTC).
 */
@Injectable()
export class CloseScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger('cycles');

  constructor(
    @Inject(CloseCycleService) private readonly close: CloseCycleService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly registry: SchedulerRegistry,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      const resumed = await this.close.resumeIfClosing();
      if (resumed)
        this.logger.log(
          { cycle: resumed.seq, status: resumed.status },
          'cycle.close_resumed',
        );
    } catch (e) {
      // CYCLE_CLOSED : une autre instance a déjà le verrou de clôture et s'en
      // charge.
      this.logger.warn(
        { err: (e as Error).message },
        'cycle.close_resume_skipped',
      );
    }
    const job = new CronJob(
      this.config.cycleCloseCron,
      () => void this.run(),
      null,
      false,
      'UTC',
    );
    this.registry.addCronJob('cycle-close', job);
    job.start();
    this.logger.log(
      { cron: this.config.cycleCloseCron },
      'cycle.scheduler_started',
    );
  }

  private async run(): Promise<void> {
    try {
      const cycle = await this.close.execute({ trigger: 'SCHEDULE' });
      this.logger.log(
        { cycle: cycle.seq, status: cycle.status },
        'cycle.scheduled_close_done',
      );
    } catch (e) {
      this.logger.error(
        { err: (e as Error).message },
        'cycle.scheduled_close_failed',
      );
    }
  }
}
