import {
  createHash,
  createPrivateKey,
  createPublicKey,
  JsonWebKey,
  KeyObject,
  sign,
  verify,
} from 'node:crypto';

/**
 * Primitives de signature ES256 (JWS compact, charge détachée — RFC 7515 annexe F).
 * Utilisées pour : la signature des requêtes des participants (vérifiée par le switch),
 * les assertions client `private_key_jwt` vers Keycloak, et la signature des webhooks du switch.
 * Implémentation synchrone (node:crypto) : utilisable dans les hooks synchrones du banc de charge.
 */
export type Jwk = JsonWebKey & { kid: string; alg?: string };

const b64url = (buf: Buffer | string): string =>
  Buffer.from(buf).toString('base64url');

export function sha256b64url(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('base64url');
}

/** Chaîne signée par le participant : méthode, chemin, horodatage, clé d'idempotence et empreinte du corps. */
export function canonicalString(
  method: string,
  path: string,
  timestamp: string,
  idempotencyKey: string,
  rawBody: Buffer | string,
): string {
  return [
    method.toUpperCase(),
    path,
    timestamp,
    idempotencyKey,
    sha256b64url(rawBody),
  ].join('\n');
}

function privateKeyOf(jwk: Jwk): KeyObject {
  return createPrivateKey({ key: jwk, format: 'jwk' });
}

function signInput(input: string, jwk: Jwk): string {
  return sign('sha256', Buffer.from(input), {
    key: privateKeyOf(jwk),
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
}

function verifyInput(input: string, signature: string, jwk: Jwk): boolean {
  const key = createPublicKey({
    key: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } as JsonWebKey,
    format: 'jwk',
  });
  return verify(
    'sha256',
    Buffer.from(input),
    { key, dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature, 'base64url'),
  );
}

function header(jwk: Jwk, typ?: string): string {
  return b64url(
    JSON.stringify({ alg: 'ES256', kid: jwk.kid, ...(typ ? { typ } : {}) }),
  );
}

export function signDetached(payload: string, privateJwk: Jwk): string {
  const h = header(privateJwk);
  return `${h}..${signInput(`${h}.${b64url(payload)}`, privateJwk)}`;
}

/** Vrai si `jws` signe `payload` avec l'une des clés publiques fournies (sélection par `kid`). */
export function verifyDetached(
  jws: string,
  payload: string,
  publicJwks: Jwk[],
): boolean {
  const parts = jws.split('.');
  if (parts.length !== 3 || parts[1] !== '') return false;
  const [h, , s] = parts as [string, string, string];
  try {
    const hdr = JSON.parse(Buffer.from(h, 'base64url').toString()) as {
      alg?: string;
      kid?: string;
    };
    if (hdr.alg !== 'ES256') return false;
    const key = publicJwks.find((k) => k.kid === hdr.kid);
    if (!key) return false;
    return verifyInput(`${h}.${b64url(payload)}`, s, key);
  } catch {
    return false;
  }
}

export function signCompactJwt(
  claims: Record<string, unknown>,
  privateJwk: Jwk,
): string {
  const h = header(privateJwk, 'JWT');
  const p = b64url(JSON.stringify(claims));
  return `${h}.${p}.${signInput(`${h}.${p}`, privateJwk)}`;
}

export function verifyCompactJwt(
  jwt: string,
  publicJwks: Jwk[],
): Record<string, unknown> | null {
  const [h, p, s] = jwt.split('.');
  if (!h || !p || !s) return null;
  try {
    const hdr = JSON.parse(Buffer.from(h, 'base64url').toString()) as {
      kid?: string;
      alg?: string;
    };
    const key = publicJwks.find((k) => k.kid === hdr.kid);
    if (hdr.alg !== 'ES256' || !key || !verifyInput(`${h}.${p}`, s, key))
      return null;
    return JSON.parse(Buffer.from(p, 'base64url').toString());
  } catch {
    return null;
  }
}

/** Partie publique d'une clé privée JWK (pour publier un JWKS). */
export function publicJwkOf(privateJwk: Jwk): Jwk {
  const { kty, crv, x, y, kid } = privateJwk;
  return { kty, crv, x, y, kid, alg: 'ES256', use: 'sig' } as Jwk;
}
