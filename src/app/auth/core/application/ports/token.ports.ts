/** Informations utiles d'un jeton Keycloak vérifié. */
export type TokenClaims = {
  sub?: string;
  azp?: string;
  preferred_username?: string;
  realm_access?: { roles?: string[] };
  resource_access?: Record<string, { roles?: string[] }>;
  [k: string]: unknown;
};

export interface TokenVerifier {
  verify(token: string): Promise<TokenClaims>;
}

/**
 * Demande à Keycloak si le jeton est toujours actif, pour couper un accès sans
 * redémarrer le switch.
 */
export interface TokenIntrospector {
  isActive(token: string): Promise<boolean>;
}

export type IssuedToken = {
  accessToken: string;
  tokenType: 'Bearer';
  /** Durée de validité, en secondes. */
  expiresIn: number;
};

/**
 * Échange client_id + secret contre un jeton d'accès (Keycloak, client
 * credentials). Mauvais identifiants → UNAUTHENTICATED ; Keycloak injoignable
 * → AUTH_UNAVAILABLE.
 */
export interface TokenIssuer {
  issue(clientId: string, clientSecret: string): Promise<IssuedToken>;
}
