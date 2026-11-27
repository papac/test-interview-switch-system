import {
  canonicalString,
  Jwk,
  verifyDetached,
} from '@vendor/infrastructure/crypto/jws';
import { Clock, DomainError } from '@vendor/domain';
import {
  RequestSignatureVerifier,
  SignedRequestInput,
} from '../../core/application/ports/token.ports';

export type JwksFetcher = (url: string) => Promise<Jwk[]>;

const header = (h: SignedRequestInput['headers'], name: string): string => {
  const v = h[name];
  return Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
};

/**
 * Intégrité et anti-rejeu (design §8.1) : JWS détaché ES256 sur méthode, chemin, horodatage,
 * clé d'idempotence et empreinte du corps, vérifié avec la clé publique publiée par le participant.
 */
export class SignatureVerifier implements RequestSignatureVerifier {
  constructor(
    private readonly fetchJwks: JwksFetcher,
    private readonly clock: Clock,
    private readonly windowSec: number,
  ) {}

  async verify(req: SignedRequestInput, jwksUrl: string): Promise<void> {
    const signature = header(req.headers, 'x-signature');
    const timestamp = header(req.headers, 'x-timestamp');
    if (!signature || !/^\d+$/.test(timestamp))
      throw new DomainError(
        'INVALID_SIGNATURE',
        'missing signature or timestamp',
      );

    const skew = Math.abs(
      Math.floor(this.clock.now().getTime() / 1000) - Number(timestamp),
    );
    if (skew > this.windowSec)
      throw new DomainError(
        'REQUEST_EXPIRED',
        `timestamp outside ±${this.windowSec}s`,
      );

    const canonical = canonicalString(
      req.method,
      req.path,
      timestamp,
      header(req.headers, 'idempotency-key'),
      req.rawBody,
    );
    if (!verifyDetached(signature, canonical, await this.fetchJwks(jwksUrl))) {
      throw new DomainError('INVALID_SIGNATURE', 'signature does not match');
    }
  }
}

/** JWKS des participants, mis en cache 5 minutes. */
export function cachedJwksFetcher(ttlMs = 300_000): JwksFetcher {
  const cache = new Map<string, { keys: Jwk[]; until: number }>();
  return async (url) => {
    const hit = cache.get(url);
    if (hit && hit.until > Date.now()) return hit.keys;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      const keys = ((await res.json()) as { keys: Jwk[] }).keys ?? [];
      cache.set(url, { keys, until: Date.now() + ttlMs });
      return keys;
    } catch {
      return hit?.keys ?? [];
    }
  };
}
