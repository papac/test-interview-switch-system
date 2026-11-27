/**
 * Banc de charge du switch (résultats dans docs/performance.md).
 * Les requêtes partent à rythme fixe (une toutes les 1000/rate ms), sans
 * attendre les réponses, comme des participants indépendants. Un outil qui
 * attend les réponses sur des connexions synchronisées (autocannon overallRate)
 * envoie des rafales artificielles : il mesure alors l'outil plutôt que le
 * switch.
 *   npm run bench -- --scenario steady --rate 20 --duration 300
 *   npm run bench -- --scenario ramp
 * Chaque requête est signée au moment de l'envoi, comme par un vrai participant
 * : la mesure comprend la vérification de signature, l'introspection (en
 * cache), Postgres et Blnk.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Agent, request } from 'undici';
import {
  fetchParticipantToken,
  signRequestHeaders,
} from '../participant-sim/signing';

const API = process.env.SWITCH_API_URL ?? 'http://localhost:13000';
const ISSUER =
  process.env.KEYCLOAK_ISSUER ?? 'http://localhost:18080/realms/switch';
const TOKEN_URL = `${ISSUER}/protocol/openid-connect/token`;
const KEYS_DIR =
  process.env.KEYS_DIR ?? join(__dirname, '..', '..', '.dev-keys');
const CODES = ['alpha-pay', 'beta-mobile', 'gamma-bank'];

export type BenchOptions = {
  scenario: 'steady' | 'ramp';
  rate?: number;
  durationSec?: number;
  save?: boolean;
};
export type StepResult = {
  rate: number;
  durationSec: number;
  requests: number;
  throughput: number;
  errors: number;
  statusCodes: Record<string, number>;
  latency: { p50: number; p90: number; p99: number; max: number };
};

async function operatorToken(): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'backoffice-e2e',
      username: 'op-risk',
      password: 'dev-only-password',
    }),
  });
  return ((await res.json()) as { access_token: string }).access_token;
}

/**
 * Limites relevées pendant le banc : on mesure le débit, pas les refus de
 * limite.
 */
async function raiseLimits(): Promise<void> {
  const token = await operatorToken();
  for (const code of CODES) {
    await fetch(`${API}/v1/admin/participants/${code}/limit`, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ limit: 1_000_000_000_000 }),
    });
  }
}

async function step(rate: number, durationSec: number): Promise<StepResult> {
  const tokens: Record<string, string> = {};
  const refresh = async () => {
    for (const c of CODES)
      tokens[c] = await fetchParticipantToken(c, {
        tokenUrl: TOKEN_URL,
        issuer: ISSUER,
        keysDir: KEYS_DIR,
      });
  };
  await refresh();
  const timer = setInterval(() => void refresh(), 60_000);
  let i = 0;
  const statusCodes: Record<string, number> = {};
  const latencies: number[] = [];
  let failures = 0;
  const dispatcher = new Agent({
    connections: Math.max(64, rate),
    keepAliveTimeout: 30_000,
  });
  const total = Math.round(rate * durationSec);
  const interval = 1000 / rate;
  const t0 = performance.now();
  const inflight: Promise<void>[] = [];
  try {
    for (let n = 0; n < total; n++) {
      const wait = t0 + n * interval - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      const from = CODES[i % 3]!;
      const to = CODES[(i + 1) % 3]!;
      i++;
      const body = JSON.stringify({
        receiver: to,
        amount: 1 + (i % 100),
        currency: 'XOF',
        type: 'TRANSFER',
      });
      const headers = {
        ...signRequestHeaders(from, KEYS_DIR, {
          method: 'POST',
          path: '/v1/payments',
          body,
          idempotencyKey: randomUUID(),
        }),
        authorization: `Bearer ${tokens[from]}`,
      };
      const started = performance.now();
      inflight.push(
        request(`${API}/v1/payments`, {
          method: 'POST',
          headers,
          body,
          dispatcher,
          headersTimeout: 10_000,
          bodyTimeout: 10_000,
        })
          .then(async (res) => {
            await res.body.dump();
            latencies.push(performance.now() - started);
            statusCodes[res.statusCode] =
              (statusCodes[res.statusCode] ?? 0) + 1;
          })
          .catch(() => void failures++),
      );
    }
    await Promise.all(inflight);
    const elapsed = (performance.now() - t0) / 1000;
    latencies.sort((a, b) => a - b);
    const q = (p: number) =>
      Math.round(
        latencies[
          Math.min(latencies.length - 1, Math.floor(latencies.length * p))
        ] ?? 0,
      );
    const errors =
      Object.entries(statusCodes)
        .filter(([s]) => !s.startsWith('2'))
        .reduce((n, [, c]) => n + c, 0) + failures;
    return {
      rate,
      durationSec,
      requests: latencies.length + failures,
      throughput: Math.round((latencies.length / elapsed) * 10) / 10,
      errors,
      statusCodes,
      latency: {
        p50: q(0.5),
        p90: q(0.9),
        p99: q(0.99),
        max: Math.round(latencies.at(-1) ?? 0),
      },
    };
  } finally {
    clearInterval(timer);
    await dispatcher.close();
  }
}

export async function runBench(
  opts: BenchOptions,
): Promise<StepResult & { steps?: StepResult[] }> {
  await raiseLimits();
  let out: StepResult & { steps?: StepResult[] };
  if (opts.scenario === 'steady') {
    out = await step(opts.rate ?? 20, opts.durationSec ?? 300);
  } else {
    const steps: StepResult[] = [];
    for (const rate of [20, 50, 100, 200, 400, 800]) {
      const r = await step(rate, opts.durationSec ?? 30);
      steps.push(r);
      console.log(JSON.stringify({ msg: 'bench.step', ...r }));
      // Saturation : la médiane dépasse 500 ms, ou plus de 1 % des requêtes
      // échouent (à 20/s, le p99 dépend déjà surtout de Blnk).
      if (r.latency.p50 > 500 || r.errors / Math.max(r.requests, 1) > 0.01)
        break;
    }
    out = { ...steps[steps.length - 1]!, steps };
  }
  if (opts.save !== false) {
    mkdirSync('bench-results', { recursive: true });
    const file = join(
      'bench-results',
      `${new Date().toISOString().replace(/[:.]/g, '-')}-${opts.scenario}.json`,
    );
    writeFileSync(
      file,
      JSON.stringify(
        { at: new Date().toISOString(), options: opts, result: out },
        null,
        2,
      ),
    );
    console.log(JSON.stringify({ msg: 'bench.saved', file }));
  }
  return out;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

if (require.main === module) {
  const scenario = (arg('scenario') ?? 'steady') as 'steady' | 'ramp';
  runBench({
    scenario,
    rate: arg('rate') ? Number(arg('rate')) : undefined,
    durationSec: arg('duration') ? Number(arg('duration')) : undefined,
  })
    .then((r) => {
      const rows = r.steps ?? [r];
      console.table(
        rows.map((s) => ({
          'cible (req/s)': s.rate,
          'débit (req/s)': s.throughput,
          requêtes: s.requests,
          erreurs: s.errors,
          'p50 (ms)': s.latency.p50,
          'p90 (ms)': s.latency.p90,
          'p99 (ms)': s.latency.p99,
          'max (ms)': s.latency.max,
        })),
      );
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
