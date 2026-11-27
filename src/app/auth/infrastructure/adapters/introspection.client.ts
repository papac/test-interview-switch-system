import { createHash, randomUUID } from 'node:crypto';
import { Jwk, signCompactJwt } from '@vendor/infrastructure/crypto/jws';
import { DomainError } from '@vendor/domain';
import { TokenIntrospector } from '../../core/application/ports/token.ports';

export type IntrospectionOptions = {
  endpoint: string;
  issuer: string;
  clientId: string;
  privateJwk: Jwk;
  cacheMs: number;
  timeoutMs?: number;
};

/**
 * Demande à Keycloak si un jeton est toujours actif (introspection, RFC 7662).
 * Le switch s'authentifie avec `private_key_jwt`, donc sans secret partagé. La
 * réponse est gardée 5 s par jeton : un accès coupé est refusé au plus 5 s
 * après. Si Keycloak ne répond pas, on refuse (AUTH_UNAVAILABLE) : on n'accepte
 * jamais par défaut.
 */
export class IntrospectionClient implements TokenIntrospector {
  private readonly cache = new Map<
    string,
    { active: boolean; until: number }
  >();

  constructor(private readonly opts: IntrospectionOptions) {}

  async isActive(token: string): Promise<boolean> {
    const key = createHash('sha256').update(token).digest('base64url');
    const hit = this.cache.get(key);
    if (hit && hit.until > Date.now()) return hit.active;

    const now = Math.floor(Date.now() / 1000);
    const assertion = signCompactJwt(
      {
        iss: this.opts.clientId,
        sub: this.opts.clientId,
        aud: this.opts.issuer,
        jti: randomUUID(),
        iat: now,
        exp: now + 60,
      },
      this.opts.privateJwk,
    );
    let active: boolean;
    try {
      const res = await fetch(this.opts.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token,
          client_id: this.opts.clientId,
          client_assertion_type:
            'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
          client_assertion: assertion,
        }),
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 3000),
      });
      if (!res.ok) throw new Error(`introspection HTTP ${res.status}`);
      active = ((await res.json()) as { active?: boolean }).active === true;
    } catch (e) {
      throw new DomainError(
        'AUTH_UNAVAILABLE',
        `identity provider unavailable: ${(e as Error).message}`,
      );
    }
    this.cache.set(key, { active, until: Date.now() + this.opts.cacheMs });
    if (this.cache.size > 10_000) this.evict();
    return active;
  }

  private evict(): void {
    const now = Date.now();
    for (const [k, v] of this.cache) if (v.until <= now) this.cache.delete(k);
  }
}
