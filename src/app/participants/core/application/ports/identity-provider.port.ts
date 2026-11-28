/** Le client Keycloak d'un participant. */
export type ParticipantClientSpec = {
  clientId: string;
  name: string;
};

/**
 * Administration du fournisseur d'identité (Keycloak) pour les participants.
 */
export interface IdentityProviderAdmin {
  /**
   * Crée le client du participant (client_id + secret), avec les rôles
   * payments:send, payments:cancel et payments:read, et renvoie son secret.
   * Si le client existe déjà, un nouveau secret lui est donné : on peut donc
   * rejouer l'inscription après un échec.
   */
  createParticipantClient(
    spec: ParticipantClientSpec,
  ): Promise<{ clientSecret: string }>;
}

export const IDENTITY_PROVIDER_ADMIN = Symbol('IDENTITY_PROVIDER_ADMIN');
