/**
 * Côté participant : obtenir son jeton auprès du switch (POST /v1/auth/token,
 * client_id + secret). Utilisé par les tests de bout en bout et le banc de
 * charge.
 */

/**
 * Secret de développement des participants de démo, déclaré dans
 * infra/keycloak/realm-switch.json. Valeur de dev uniquement.
 */
export const devClientSecret = (code: string): string => `dev-secret-${code}`;

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

/** Jeton d'accès, gardé en cache jusqu'à 30 s avant son expiration. */
export async function fetchParticipantToken(
  apiUrl: string,
  clientId: string,
  clientSecret: string = devClientSecret(clientId),
): Promise<string> {
  const key = `${clientId}\n${clientSecret}`;
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt - 30_000 > Date.now()) return cached.token;
  const res = await fetch(`${apiUrl}/v1/auth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ clientId, clientSecret }),
  });
  const json = (await res.json()) as {
    accessToken?: string;
    expiresIn?: number;
    code?: string;
  };
  if (!res.ok || !json.accessToken)
    throw new Error(
      `token refused for ${clientId}: ${json.code ?? res.status}`,
    );
  tokenCache.set(key, {
    token: json.accessToken,
    expiresAt: Date.now() + (json.expiresIn ?? 300) * 1000,
  });
  return json.accessToken;
}

export function clearTokenCache(): void {
  tokenCache.clear();
}
