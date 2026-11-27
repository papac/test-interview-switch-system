import { JWTVerifyGetKey, jwtVerify } from 'jose';
import { DomainError } from '@vendor/domain';
import {
  TokenClaims,
  TokenVerifier,
} from '../../core/application/ports/token.ports';

/**
 * Vérifie un jeton d'accès Keycloak : signature (clés du realm), émetteur,
 * audience et date d'expiration.
 */
export class JwtVerifier implements TokenVerifier {
  constructor(
    private readonly keys: JWTVerifyGetKey,
    private readonly issuer: string,
    private readonly audience: string,
  ) {}

  async verify(token: string): Promise<TokenClaims> {
    try {
      const { payload } = await jwtVerify(token, this.keys, {
        issuer: this.issuer,
        audience: this.audience,
        clockTolerance: 5,
      });
      return payload as TokenClaims;
    } catch (e) {
      throw new DomainError(
        'UNAUTHENTICATED',
        `invalid token: ${(e as Error).name}`,
      );
    }
  }
}
