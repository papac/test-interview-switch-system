import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

export const ROOT = join(__dirname, '..', '..');
export const API = process.env.SWITCH_API_URL ?? 'http://localhost:13000';
export const SIM = process.env.SIM_URL ?? 'http://localhost:14000';
export const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:18080';
export const ISSUER = `${KEYCLOAK}/realms/switch`;
export const TOKEN_URL = `${ISSUER}/protocol/openid-connect/token`;
export const KEYS_DIR = join(ROOT, '.dev-keys');

export function compose(args: string[]): string {
  return execFileSync('docker', ['compose', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function containerStartedAt(service: string): string {
  const id = compose(['ps', '-q', service]).trim();
  return execFileSync('docker', ['inspect', '-f', '{{.State.StartedAt}}', id], {
    encoding: 'utf8',
  }).trim();
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitUntil<T>(
  probe: () => Promise<T | undefined | false>,
  timeoutMs: number,
  intervalMs = 250,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const v = await probe();
      if (v) return v;
    } catch (e) {
      last = e;
    }
    await sleep(intervalMs);
  }
  throw new Error(
    `condition not met within ${timeoutMs} ms${last ? `: ${(last as Error).message}` : ''}`,
  );
}

export async function waitForHealthy(
  service: string,
  url: string,
  timeoutMs = 90_000,
): Promise<void> {
  await waitUntil(
    async () => (await fetch(url).catch(() => undefined))?.ok,
    timeoutMs,
    500,
  );
}

export async function http(
  method: string,
  url: string,
  opts: { headers?: Record<string, string>; body?: string } = {},
) {
  const res = await fetch(url, {
    method,
    headers: opts.headers,
    body: opts.body,
  });
  const text = await res.text();
  let body: any;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
}
