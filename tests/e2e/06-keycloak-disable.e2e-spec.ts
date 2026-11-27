/**
 * Vérification jury n°6 : un participant désactivé dans le fournisseur d'identité ne peut plus envoyer de paiement,
 * sans redémarrage du switch.
 */
import { clearTokenCache } from '../../tools/participant-sim/signing';
import { ParticipantClient } from '../support/participant-client';
import { containerStartedAt, KEYCLOAK, waitUntil } from '../support/stack';
import { freshCycle } from '../support/cycle';

async function adminToken(): Promise<string> {
  const res = await fetch(
    `${KEYCLOAK}/realms/master/protocol/openid-connect/token`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'password',
        client_id: 'admin-cli',
        username: 'admin',
        password: 'admin',
      }),
    },
  );
  return ((await res.json()) as { access_token: string }).access_token;
}

async function setClientEnabled(
  clientId: string,
  enabled: boolean,
): Promise<void> {
  const token = await adminToken();
  const headers = {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
  };
  const [client] = (await (
    await fetch(
      `${KEYCLOAK}/admin/realms/switch/clients?clientId=${clientId}`,
      { headers },
    )
  ).json()) as any[];
  const res = await fetch(
    `${KEYCLOAK}/admin/realms/switch/clients/${client.id}`,
    { method: 'PUT', headers, body: JSON.stringify({ ...client, enabled }) },
  );
  if (!res.ok) throw new Error(`keycloak admin ${res.status}`);
}

describe('06 — participant désactivé dans Keycloak', () => {
  beforeAll(freshCycle);
  afterAll(async () => {
    await setClientEnabled('gamma-bank', true);
    clearTokenCache();
  });

  it('refuses the participant within seconds, with the same token, without restarting the switch', async () => {
    const gamma = ParticipantClient.for('gamma-bank');
    const startedAt = containerStartedAt('switch-api');
    expect(
      (await gamma.sendPayment({ receiver: 'beta-mobile', amount: 10 })).status,
    ).toBe(201);

    await setClientEnabled('gamma-bank', false);
    const disabledAt = Date.now();
    const refused = await waitUntil(
      async () => {
        const r = await gamma.sendPayment({
          receiver: 'beta-mobile',
          amount: 10,
        });
        return r.status === 401 ? r : undefined;
      },
      10_000,
      500,
    );
    expect(Date.now() - disabledAt).toBeLessThanOrEqual(6_000 + 1_000);
    expect(refused.body.code).toBe('UNAUTHENTICATED');

    clearTokenCache();
    await expect(gamma.token()).rejects.toThrow(/token refused/);
    expect(containerStartedAt('switch-api')).toBe(startedAt);
  });
});
