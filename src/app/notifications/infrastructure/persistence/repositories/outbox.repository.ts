import { DataSource } from 'typeorm';
import { currentContext } from '@vendor/infrastructure/adapters/logger/context';
import {
  currentManager,
  inTransaction,
} from '@vendor/infrastructure/database/typeorm-transaction-runner';
import { newId } from '@vendor/domain';
import { EventFeed } from '../../../core/application/ports/event-feed.port';
import { Outbox } from '../../../core/application/ports/outbox.port';
import {
  DueEvent,
  OutboxStore,
} from '../../../core/application/ports/outbox-store.port';
import {
  EventEnvelope,
  NewEvent,
} from '../../../core/domain/entities/outbox-event';

/**
 * Outbox stockée dans Postgres, avec une séquence par participant. La ligne
 * `participant_event_seq` reste verrouillée jusqu'au commit, donc les numéros
 * suivent l'ordre des commits : un lecteur ne saute jamais un événement pas
 * encore visible. Les verrous sont pris dans l'ordre des participants, pour
 * éviter que deux transactions A→B et B→A s'attendent mutuellement.
 */
export class TypeOrmOutboxRepository implements Outbox, OutboxStore, EventFeed {
  constructor(private readonly ds: DataSource) {}

  private q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return currentManager(this.ds).query(sql, params);
  }

  async enqueue(events: NewEvent[]): Promise<void> {
    if (!inTransaction())
      throw new Error(
        'Outbox.enqueue must run inside the business transaction',
      );
    const traceContext = currentContext().traceparent ?? null;
    const sorted = [...events].sort((a, b) =>
      a.participantId.localeCompare(b.participantId),
    );
    for (const e of sorted) {
      const [row] = await this.q<{ last_seq: string }>(
        `INSERT INTO participant_event_seq (participant_id, last_seq) VALUES ($1, 1)
         ON CONFLICT (participant_id) DO UPDATE SET last_seq = participant_event_seq.last_seq + 1
         RETURNING last_seq`,
        [e.participantId],
      );
      await this.q(
        `INSERT INTO outbox_events (id, participant_id, seq, type, payload, payment_ref, trace_context)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          newId(),
          e.participantId,
          row!.last_seq,
          e.type,
          JSON.stringify(e.payload),
          e.paymentRef ?? null,
          traceContext,
        ],
      );
    }
  }

  async claimDue(limit: number): Promise<DueEvent[]> {
    const rows = await this.q(
      `SELECT o.*, p.webhook_url FROM outbox_events o JOIN participants p ON p.id = o.participant_id
       WHERE o.status = 'PENDING' AND o.next_attempt_at <= now()
       ORDER BY o.created_at
       LIMIT $1
       FOR UPDATE OF o SKIP LOCKED`,
      [limit],
    );
    return rows.map((r: any) => ({
      id: r.id,
      participantId: r.participant_id,
      seq: Number(r.seq),
      type: r.type,
      payload: r.payload,
      paymentRef: r.payment_ref,
      traceContext: r.trace_context,
      attempts: Number(r.attempts),
      createdAt: r.created_at,
      targetUrl: r.webhook_url,
    }));
  }

  async markDelivered(id: string): Promise<void> {
    await this.q(
      `UPDATE outbox_events SET status = 'DELIVERED', delivered_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1`,
      [id],
    );
  }

  async markFailed(
    id: string,
    attempts: number,
    nextAttemptAt: Date,
    error: string,
  ): Promise<void> {
    await this.q(
      `UPDATE outbox_events SET attempts = $2, next_attempt_at = $3, last_error = $4 WHERE id = $1`,
      [id, attempts, nextAttemptAt, error],
    );
  }

  async markDead(id: string, attempts: number, error: string): Promise<void> {
    await this.q(
      `UPDATE outbox_events SET status = 'DEAD', attempts = $2, last_error = $3 WHERE id = $1`,
      [id, attempts, error],
    );
  }

  async listForParticipant(
    participantId: string,
    afterSeq: number,
    limit: number,
  ): Promise<EventEnvelope[]> {
    const rows = await this.q(
      `SELECT id, seq, type, payload, created_at FROM outbox_events
       WHERE participant_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`,
      [participantId, afterSeq, limit],
    );
    return rows.map((r: any) => ({
      id: r.id,
      seq: Number(r.seq),
      type: r.type,
      occurredAt: new Date(r.created_at).toISOString(),
      data: r.payload,
    }));
  }

  async replay(eventId: string): Promise<boolean> {
    // Pour un UPDATE, le driver pg renvoie [lignes, nombre de lignes
    // modifiées].
    const [, affected] = (await this.q(
      `UPDATE outbox_events SET status = 'PENDING', attempts = 0, next_attempt_at = now() WHERE id = $1 AND status = 'DEAD'`,
      [eventId],
    )) as unknown as [unknown[], number];
    return affected > 0;
  }
}
