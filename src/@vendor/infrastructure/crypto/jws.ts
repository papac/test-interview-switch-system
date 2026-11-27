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
 * Fonctions de signature ES256 (JWS à contenu détaché, RFC 7515 annexe F).
 * Trois usages : vérifier les requêtes signées des participants, créer les
 * assertions `private_key_jwt` envoyées à Keycloak, et signer les webhooks du
 * switch. Le code est synchrone (node:crypto) pour servir aussi dans le banc de
 * charge.
 */
export type Jwk = JsonWebKey & { kid: string; alg?: string };

const b64url = (buf: Buffer | string): string =>
  Buffer.from(buf).toString('base64url');

export function sha256b64url(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('base64url');
}

/**
 * Texte signé par le participant : méthode, chemin, horodatage, clé
 * d'idempotence et empreinte du corps.
 */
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

/**
 * Vrai si `jws` est une signature valide de `payload` par l'une des clés
 * publiques données (choisie par son `kid`).
 */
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

/**
 * Garde seulement la partie publique d'une clé privée JWK, pour pouvoir la
 * publier.
 */
export function publicJwkOf(privateJwk: Jwk): Jwk {
  const { kty, crv, x, y, kid } = privateJwk;
  return { kty, crv, x, y, kid, alg: 'ES256', use: 'sig' } as Jwk;
}
