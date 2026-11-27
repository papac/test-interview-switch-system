import { DueEvent } from './outbox-store.port';

export interface WebhookSender {
  send(event: DueEvent): Promise<'OK' | 'FAILED'>;
}

export const WEBHOOK_SENDER = Symbol('WEBHOOK_SENDER');
