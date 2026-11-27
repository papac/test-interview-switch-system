import { Clock } from '@vendor/domain';
import { TransactionRunner } from '@vendor/domain/ports';
import { nextAttemptDelay } from '../../domain/policies/retry.policy';
import { OutboxStore } from '../ports/outbox-store.port';
import { WebhookSender } from '../ports/webhook-sender.port';

const PARALLELISM = 10;

/**
 * Envoie un lot d'événements à livrer. Les lignes restent verrouillées jusqu'au
 * commit : si le processus est tué en plein envoi, la transaction est annulée
 * et les événements seront envoyés à nouveau (au moins une fois).
 */
export class DeliverDueEventsService {
  constructor(
    private readonly store: OutboxStore,
    private readonly sender: WebhookSender,
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
  ) {}

  execute(
    batchSize = 100,
  ): Promise<{ delivered: number; failed: number; dead: number }> {
    return this.runner.run(async () => {
      const due = await this.store.claimDue(batchSize);
      const result = { delivered: 0, failed: 0, dead: 0 };
      for (let i = 0; i < due.length; i += PARALLELISM) {
        const slice = due.slice(i, i + PARALLELISM);
        const outcomes = await Promise.all(
          slice.map((e) => this.sender.send(e).catch(() => 'FAILED' as const)),
        );
        for (const [j, outcome] of outcomes.entries()) {
          const e = slice[j]!;
          if (outcome === 'OK') {
            await this.store.markDelivered(e.id);
            result.delivered++;
            continue;
          }
          const now = this.clock.now();
          const delay = nextAttemptDelay(e.attempts + 1, e.createdAt, now);
          if (delay === null) {
            await this.store.markDead(
              e.id,
              e.attempts + 1,
              'delivery failed for more than 24h',
            );
            result.dead++;
          } else {
            await this.store.markFailed(
              e.id,
              e.attempts + 1,
              new Date(now.getTime() + delay),
              'webhook delivery failed',
            );
            result.failed++;
          }
        }
      }
      return result;
    });
  }
}
