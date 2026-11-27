import { Logger } from '@nestjs/common';
import { runWithContext } from '@vendor/infrastructure/adapters/logger/context';
import { continueTrace } from '@vendor/infrastructure/adapters/logger/traceparent';
import { Jwk, signDetached } from '@vendor/infrastructure/crypto/jws';
import { DueEvent } from '../../core/application/ports/outbox-store.port';
import { WebhookSender } from '../../core/application/ports/webhook-sender.port';

/**
 * Envoie un événement au participant : JSON signé avec la clé du switch
 * (en-tête X-Switch-Signature). L'identifiant et le numéro de séquence
 * permettent au participant d'ignorer les doublons et de garder l'ordre. La
 * trace W3C est transmise.
 */
export class HttpWebhookSender implements WebhookSender {
  private readonly logger = new Logger('notifier');

  constructor(
    private readonly privateJwk: Jwk,
    private readonly timeoutMs = 5_000,
  ) {}

  send(event: DueEvent): Promise<'OK' | 'FAILED'> {
    const trace = continueTrace(event.traceContext);
    return runWithContext(
      {
        trace_id: trace.traceId,
        span_id: trace.spanId,
        traceparent: trace.traceparent,
        payment_ref: event.paymentRef ?? undefined,
      },
      async () => {
        const body = JSON.stringify({
          id: event.id,
          seq: event.seq,
          type: event.type,
          occurredAt: event.createdAt.toISOString(),
          data: event.payload,
        });
        const started = Date.now();
        try {
          const res = await fetch(event.targetUrl, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-event-id': event.id,
              'x-event-seq': String(event.seq),
              'x-switch-signature': signDetached(body, this.privateJwk),
              traceparent: trace.traceparent,
            },
            body,
            signal: AbortSignal.timeout(this.timeoutMs),
          });
          const ok = res.status >= 200 && res.status < 300;
          this.logger.log(
            {
              event_id: event.id,
              event_type: event.type,
              status: res.status,
              attempt: event.attempts + 1,
              duration_ms: Date.now() - started,
            },
            ok ? 'webhook.delivered' : 'webhook.failed',
          );
          return ok ? 'OK' : 'FAILED';
        } catch (e) {
          this.logger.warn(
            {
              event_id: event.id,
              event_type: event.type,
              attempt: event.attempts + 1,
              err: (e as Error).name,
            },
            'webhook.failed',
          );
          return 'FAILED';
        }
      },
    );
  }
}
