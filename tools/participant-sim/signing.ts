/**
 * Côté participant simulé : obtenir le jeton Keycloak avec `private_key_jwt` et
 * signer les requêtes. Utilisé par le simulateur, les tests de bout en bout et
 * le banc de charge.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  canonicalString,
  Jwk,
  signCompactJwt,
  signDetached,
} from '@vendor/infrastructure/crypto/jws';

export type TokenOptions = {
  tokenUrl: string;
  issuer: string;
  keysDir: string;
};

const keyCache = new Map<string, Jwk>();
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

export function loadPrivateKey(owner: string, keysDir: string): Jwk {
  const path = join(keysDir, `${owner}.private.jwk.json`);
  let key = keyCache.get(path);
  if (!key) {
    key = JSON.parse(readFileSync(path, 'utf8')) as Jwk;
    keyCache.set(path, key);
  }
  return key;
}

export function clientAssertion(
  clientId: string,
  audience: string,
  privateJwk: Jwk,
): string {
  const now = Math.floor(Date.now() / 1000);
  return signCompactJwt(
    {
      iss: clientId,
      sub: clientId,
      aud: audience,
      jti: randomUUID(),
      iat: now,
      exp: now + 60,
    },
    privateJwk,
  );
}

/**
 * Jeton d'accès du participant (client credentials), gardé en cache jusqu'à 30
 * s avant son expiration.
 */
export async function fetchParticipantToken(
  code: string,
  opts: TokenOptions,
): Promise<string> {
  const cached = tokenCache.get(code);
  if (cached && cached.expiresAt - 30_000 > Date.now()) return cached.token;
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: code,
    client_assertion_type:
      'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: clientAssertion(
      code,
      opts.issuer,
      loadPrivateKey(code, opts.keysDir),
    ),
  });
  const res = await fetch(opts.tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  const json = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token)
    throw new Error(
      `token refused for ${code}: ${json.error ?? res.status} ${json.error_description ?? ''}`,
    );
  tokenCache.set(code, {
    token: json.access_token,
    expiresAt: Date.now() + (json.expires_in ?? 300) * 1000,
  });
  return json.access_token;
}

export function clearTokenCache(): void {
  tokenCache.clear();
}

/**
 * En-têtes d'une requête signée : X-Timestamp (secondes depuis 1970),
 * Idempotency-Key et X-Signature.
 */
export function signRequestHeaders(
  code: string,
  keysDir: string,
  req: {
    method: string;
    path: string;
    body: string;
    idempotencyKey?: string;
    timestamp?: number;
  },
): Record<string, string> {
  const timestamp = String(req.timestamp ?? Math.floor(Date.now() / 1000));
  const idempotencyKey = req.idempotencyKey ?? '';
  const canonical = canonicalString(
    req.method,
    req.path,
    timestamp,
    idempotencyKey,
    req.body,
  );
  return {
    'x-timestamp': timestamp,
    'x-signature': signDetached(canonical, loadPrivateKey(code, keysDir)),
    ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    'content-type': 'application/json',
  };
}
