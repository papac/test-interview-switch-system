import { FixedClock } from '@vendor/domain';
import { DueEvent, OutboxStore } from '../ports/outbox-store.port';
import { DeliverDueEventsService } from './deliver-due-events.service';
import { WebhookSender } from '../ports/webhook-sender.port';

class FakeStore implements OutboxStore {
  events: (DueEvent & {
    status: string;
    nextAttemptAt?: Date;
    lastError?: string;
  })[] = [];
  async claimDue(limit: number) {
    return this.events.filter((e) => e.status === 'PENDING').slice(0, limit);
  }
  async markDelivered(id: string) {
    this.find(id).status = 'DELIVERED';
  }
  async markFailed(
    id: string,
    attempts: number,
    nextAttemptAt: Date,
    error: string,
  ) {
    Object.assign(this.find(id), { attempts, nextAttemptAt, lastError: error });
  }
  async markDead(id: string, attempts: number, error: string) {
    Object.assign(this.find(id), {
      status: 'DEAD',
      attempts,
      lastError: error,
    });
  }
  private find(id: string) {
    return this.events.find((e) => e.id === id)!;
  }
}

const event = (id: string, createdAt: Date, attempts = 0) => ({
  id,
  participantId: 'p1',
  seq: 1,
  type: 'payment.accepted' as const,
  payload: { reference: 'PAY-1' },
  paymentRef: 'PAY-1',
  traceContext: null,
  attempts,
  createdAt,
  targetUrl: 'http://sim/webhooks/alpha-pay',
  status: 'PENDING',
});

describe('DeliverDueEventsService', () => {
  const now = new Date('2026-11-27T10:00:00Z');
  const runner = { run: <T>(fn: () => Promise<T>) => fn() };

  it('marks delivered events', async () => {
    const store = new FakeStore();
    store.events.push(event('e1', now));
    const sender: WebhookSender = { send: async () => 'OK' };
    const result = await new DeliverDueEventsService(
      store,
      sender,
      runner,
      new FixedClock(now),
    ).execute();
    expect(result).toEqual({ delivered: 1, failed: 0, dead: 0 });
    expect(store.events[0]!.status).toBe('DELIVERED');
  });

  it('reschedules a failed delivery with backoff', async () => {
    const store = new FakeStore();
    store.events.push(event('e1', now, 2));
    const sender: WebhookSender = { send: async () => 'FAILED' };
    const result = await new DeliverDueEventsService(
      store,
      sender,
      runner,
      new FixedClock(now),
    ).execute();
    expect(result.failed).toBe(1);
    expect(store.events[0]).toMatchObject({ status: 'PENDING', attempts: 3 });
    expect(store.events[0]!.nextAttemptAt!.getTime() - now.getTime()).toBe(
      8_000,
    );
  });

  it('gives up after 24 hours and marks the event DEAD', async () => {
    const store = new FakeStore();
    store.events.push(
      event('e1', new Date(now.getTime() - 25 * 3_600_000), 30),
    );
    const sender: WebhookSender = { send: async () => 'FAILED' };
    const result = await new DeliverDueEventsService(
      store,
      sender,
      runner,
      new FixedClock(now),
    ).execute();
    expect(result.dead).toBe(1);
    expect(store.events[0]!.status).toBe('DEAD');
  });
});
