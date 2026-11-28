/**
 * Simulateur des participants de démo (alpha-pay, beta-mobile, gamma-bank,
 * delta-wallet, et ceux inscrits ensuite). Il reçoit les webhooks du switch,
 * vérifie leur signature (clé publique du switch) et ignore les doublons.
 */
import express from 'express';
import pino from 'pino';
import { Jwk, verifyDetached } from '@vendor/infrastructure/crypto/jws';
import { buildLoggerOptions } from '@vendor/infrastructure/adapters/logger/redaction';
import { continueTrace } from '@vendor/infrastructure/adapters/logger/traceparent';
import { WebhookInbox } from './webhook-inbox';

const SWITCH_JWKS_URL =
  process.env.SWITCH_JWKS_URL ?? 'http://switch-api:3000/.well-known/jwks.json';
const PORT = Number(process.env.PORT ?? 4000);

const log = pino(
  buildLoggerOptions({
    serviceName: 'participant-sim',
    appEnv: process.env.APP_ENV ?? 'development',
  }),
);
const inbox = new WebhookInbox();
let switchKeys: { keys: Jwk[]; fetchedAt: number } | undefined;

async function switchJwks(force = false): Promise<Jwk[]> {
  if (!force && switchKeys && Date.now() - switchKeys.fetchedAt < 300_000)
    return switchKeys.keys;
  const res = await fetch(SWITCH_JWKS_URL);
  const json = (await res.json()) as { keys: Jwk[] };
  switchKeys = { keys: json.keys, fetchedAt: Date.now() };
  return json.keys;
}

const app = express();

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.post('/webhooks/:code', express.raw({ type: '*/*' }), async (req, res) => {
  const code = req.params.code;
  const raw = (req.body as Buffer).toString('utf8');
  const trace = continueTrace(req.header('traceparent'));
  const signature = req.header('x-switch-signature') ?? '';
  let valid = verifyDetached(signature, raw, await switchJwks());
  if (!valid) valid = verifyDetached(signature, raw, await switchJwks(true));
  let event: { id?: string; type?: string; data?: { reference?: string } } = {};
  try {
    event = JSON.parse(raw);
  } catch {
    /* corps illisible : la requête est refusée plus bas */
  }
  const ctx = {
    participant: code,
    trace_id: trace.traceId,
    payment_ref: event.data?.reference,
    event_type: event.type,
  };
  if (!valid || !event.id) {
    log.warn(ctx, 'webhook.rejected');
    return res.status(401).end();
  }
  const fresh = inbox.receive(code, event.id, event);
  log.info(
    { ...ctx, event_id: event.id, duplicate: !fresh },
    'webhook.received',
  );
  return res.status(204).end();
});

app.get('/inbox/:code', (req, res) => {
  const ids = inbox.eventIds(req.params.code);
  res.json({
    eventIds: ids,
    count: ids.length,
    events: inbox.events(req.params.code),
  });
});

app.delete('/inbox', (_req, res) => {
  inbox.clear();
  res.status(204).end();
});

app.listen(PORT, () => log.info({ port: PORT }, 'sim.started'));
