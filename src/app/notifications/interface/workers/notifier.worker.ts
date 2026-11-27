import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { DeliverDueEventsService } from '../../core/application/services/deliver-due-events.service';

const IDLE_MS = 200;
const ERROR_BACKOFF_MS = 1_000;

/**
 * Boucle du processus switch-notifier : envoie les événements en continu et
 * s'arrête proprement sur SIGTERM.
 */
@Injectable()
export class NotifierWorker
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger('notifier');
  private running = false;
  private loop?: Promise<void>;

  constructor(
    @Inject(DeliverDueEventsService)
    private readonly deliver: DeliverDueEventsService,
  ) {}

  onApplicationBootstrap(): void {
    this.running = true;
    this.loop = this.run();
    this.logger.log('notifier.started');
  }

  async onApplicationShutdown(): Promise<void> {
    this.running = false;
    await this.loop;
  }

  private async run(): Promise<void> {
    while (this.running) {
      try {
        const r = await this.deliver.execute(100);
        if (r.delivered + r.failed + r.dead > 0)
          this.logger.log(r, 'notifier.batch');
        else await sleep(IDLE_MS);
      } catch (e) {
        this.logger.error(
          { err: (e as Error).message },
          'notifier.batch_failed',
        );
        await sleep(ERROR_BACKOFF_MS);
      }
    }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
