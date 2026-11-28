/**
 * Simulateur des participants de démo (alpha-pay, beta-mobile, gamma-bank,
 * delta-wallet). Il :
 * - publie la clé publique de chacun (lue par Keycloak pour private_key_jwt, et
 *   par le switch pour vérifier les signatures) ;
 * - prépare des requêtes signées (pour les collections Bruno et Postman) ;
 * - reçoit les webhooks du switch, vérifie leur signature et ignore les
 *   doublons.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import pino from 'pino';
import {
  Jwk,
  publicJwkOf,
  verifyDetached,
} from '@vendor/infrastructure/crypto/jws';
import { buildLoggerOptions } from '@vendor/infrastructure/adapters/logger/redaction';
import { continueTrace } from '@vendor/infrastructure/adapters/logger/traceparent';
import {
  fetchParticipantToken,
  loadPrivateKey,
  signRequestHeaders,
} from './signing';
import { WebhookInbox } from './webhook-inbox';
import { generateKeys } from '../keygen/keygen';

const PARTICIPANTS = ['alpha-pay', 'beta-mobile', 'gamma-bank', 'delta-wallet'];
const KEYS_DIR = process.env.KEYS_DIR ?? '/keys';
/**
 * Participants inscrits après coup (POST /v1/admin/participants) : le
 * simulateur leur crée une clé à la première demande, dans ce dossier (perdu
 * au redémarrage du conteneur ; une nouvelle clé est alors créée, et Keycloak
 * la relit à l'adresse JWKS).
 */
const EXTRA_KEYS_DIR = process.env.EXTRA_KEYS_DIR ?? '/tmp/sim-keys';
const CODE = /^[a-z0-9][a-z0-9-]{2,39}$/;

/** Dossier des clés du participant, ou null si le code n'est pas valable. */
function keysDirFor(code: string): string | null {
  if (PARTICIPANTS.includes(code)) return KEYS_DIR;
  if (!CODE.test(code)) return null;
  generateKeys(EXTRA_KEYS_DIR, undefined, [code]);
  return EXTRA_KEYS_DIR;
}
const ISSUER =
  process.env.KEYCLOAK_ISSUER ?? 'http://localhost:18080/realms/switch';
const TOKEN_URL =
  process.env.KEYCLOAK_TOKEN_URL ??
  'http://keycloak:8080/realms/switch/protocol/openid-connect/token';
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

app.get('/participants/:code/jwks', (req, res) => {
  const dir = keysDirFor(req.params.code);
  if (!dir) return res.status(404).end();
  const publicJwk = JSON.parse(
    readFileSync(join(dir, `${req.params.code}.public.jwk.json`), 'utf8'),
  );
  return res.json({ keys: [publicJwk] });
});

/**
 * Pour les démos : construit les en-têtes d'une requête signée par le
 * participant (jeton et signature).
 */
app.post('/participants/:code/prepare', express.json(), async (req, res) => {
  const code = req.params.code;
  const keysDir = keysDirFor(code);
  if (!keysDir) return res.status(404).end();
  const {
    method = 'POST',
    path,
    body,
  } = req.body as { method?: string; path: string; body?: unknown };
  const rawBody = body === undefined ? '' : JSON.stringify(body);
  const idempotencyKey =
    method.toUpperCase() === 'POST' && path === '/v1/payments'
      ? randomUUID()
      : undefined;
  try {
    const token = await fetchParticipantToken(code, {
      tokenUrl: TOKEN_URL,
      issuer: ISSUER,
      keysDir,
    });
    const headers = signRequestHeaders(code, keysDir, {
      method,
      path,
      body: rawBody,
      idempotencyKey,
    });
    return res.json({
      headers: { authorization: `Bearer ${token}`, ...headers },
      rawBody,
    });
  } catch (e) {
    log.warn(
      { participant: code, err: (e as Error).message },
      'sim.prepare_failed',
    );
    return res.status(502).json({ error: (e as Error).message });
  }
});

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

// Au démarrage, vérifie que les clés sont lisibles, pour échouer tout de suite
// sinon.
for (const p of PARTICIPANTS) publicJwkOf(loadPrivateKey(p, KEYS_DIR));

app.listen(PORT, () => log.info({ port: PORT }, 'sim.started'));
