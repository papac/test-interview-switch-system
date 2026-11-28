/** Le client Keycloak d'un participant. */
export type ParticipantClientSpec = {
  clientId: string;
  name: string;
  /** Adresse où le participant publie sa clé publique (JWKS). */
  jwksUrl: string;
};

/**
 * Administration du fournisseur d'identité (Keycloak) pour les participants.
 */
export interface IdentityProviderAdmin {
  /**
   * Crée le client du participant, ou le met à jour s'il existe déjà, et lui
   * donne les rôles payments:send, payments:cancel et payments:read. Peut être
   * rejoué sans risque.
   */
  upsertParticipantClient(spec: ParticipantClientSpec): Promise<void>;
}

export const IDENTITY_PROVIDER_ADMIN = Symbol('IDENTITY_PROVIDER_ADMIN');
