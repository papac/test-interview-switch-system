import { EventType } from '../../domain/entities/outbox-event';

export type DueEvent = {
  id: string;
  participantId: string;
  seq: number;
  type: EventType;
  payload: Record<string, unknown>;
  paymentRef: string | null;
  traceContext: string | null;
  attempts: number;
  createdAt: Date;
  targetUrl: string;
};

/**
 * Accès du notifier aux événements à envoyer. `claimDue` verrouille les lignes
 * (FOR UPDATE SKIP LOCKED) dans la transaction en cours.
 */
export interface OutboxStore {
  claimDue(limit: number): Promise<DueEvent[]>;
  markDelivered(id: string): Promise<void>;
  markFailed(
    id: string,
    attempts: number,
    nextAttemptAt: Date,
    error: string,
  ): Promise<void>;
  markDead(id: string, attempts: number, error: string): Promise<void>;
}

export const OUTBOX_STORE = Symbol('OUTBOX_STORE');
