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

export type SignedRequestInput = {
  method: string;
  path: string;
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
};

export interface RequestSignatureVerifier {
  verify(req: SignedRequestInput, jwksUrl: string): Promise<void>;
}
