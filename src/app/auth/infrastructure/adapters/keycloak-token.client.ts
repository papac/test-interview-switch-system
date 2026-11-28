import { DomainError } from '@vendor/domain';
import {
  IssuedToken,
  TokenIssuer,
} from '../../core/application/ports/token.ports';

/**
 * Demande le jeton à Keycloak (OAuth2 client credentials, client_id + secret).
 */
export class KeycloakTokenClient implements TokenIssuer {
  constructor(
    private readonly tokenEndpoint: string,
    private readonly timeoutMs = 5000,
  ) {}

  async issue(clientId: string, clientSecret: string): Promise<IssuedToken> {
    let res: Response;
    try {
      res = await fetch(this.tokenEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      throw new DomainError(
        'AUTH_UNAVAILABLE',
        `keycloak unavailable: ${(e as Error).message}`,
      );
    }
    if (res.status === 400 || res.status === 401)
      throw new DomainError('UNAUTHENTICATED', 'invalid client credentials');
    if (!res.ok)
      throw new DomainError('AUTH_UNAVAILABLE', `keycloak HTTP ${res.status}`);
    const json = (await res.json()) as {
      access_token: string;
      expires_in: number;
    };
    return {
      accessToken: json.access_token,
      tokenType: 'Bearer',
      expiresIn: json.expires_in,
    };
  }
}
