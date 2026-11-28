/**
 * Inscription d'un participant par l'API : client Keycloak, fiche, solde dans
 * le cycle ouvert. Le participant peut payer tout de suite, sans redémarrage ni
 * clôture. Sa clé est créée par le simulateur, qui signe ses requêtes.
 */
import { randomUUID } from 'node:crypto';
import { OperatorClient } from '../support/operator-client';
import { ParticipantClient } from '../support/participant-client';
import { API, http, SIM } from '../support/stack';

const code = `e2e-${Date.now().toString(36)}`;

/** Requête signée par le simulateur pour le nouveau participant. */
async function asNewParticipant(method: string, path: string, body?: object) {
  const res = await fetch(`${SIM}/participants/${code}/prepare`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method, path, body }),
  });
  if (!res.ok) throw new Error(`prepare ${res.status}: ${await res.text()}`);
  const { headers, rawBody } = (await res.json()) as {
    headers: Record<string, string>;
    rawBody: string;
  };
  return http(method, `${API}${path}`, {
    headers,
    body: rawBody || undefined,
  });
}

describe('14 — inscription d’un participant', () => {
  let risk: OperatorClient;
  afterAll(async () => {
    await risk?.post(`/v1/admin/participants/${code}/suspend`);
  });

  it('registers a participant who can pay immediately, then suspends and reactivates it', async () => {
    const admin = await OperatorClient.as('op-admin');
    const viewer = await OperatorClient.as('op-viewer');
    risk = await OperatorClient.as('op-risk');
    const body = {
      code,
      name: 'Participant e2e (simulé)',
      type: 'FINTECH',
      jwksUrl: `http://participant-sim:4000/participants/${code}/jwks`,
      webhookUrl: `http://participant-sim:4000/webhooks/${code}`,
      exposureLimit: 500_000,
      onboardingGated: false,
    };

    expect((await viewer.post('/v1/admin/participants', body)).status).toBe(
      403,
    );
    const created = await admin.post('/v1/admin/participants', body);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      code,
      status: 'ACTIVE',
      exposureLimit: '500000',
      openCycle: { joined: true },
    });
    const again = await admin.post('/v1/admin/participants', body);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ALREADY_EXISTS');

    expect(
      (await viewer.get(`/v1/admin/participants/${code}`)).body,
    ).toMatchObject({ code, jwksUrl: body.jwksUrl });
    const positions = await viewer.get('/v1/admin/participants/positions');
    expect(positions.body.items).toContainEqual({
      participant: code,
      limit: '500000',
      net: '0',
      available: '500000',
    });

    const received = await ParticipantClient.for('alpha-pay').sendPayment({
      receiver: code,
      amount: 1_000,
    });
    expect(received.status).toBe(201);
    const sent = await asNewParticipant('POST', '/v1/payments', {
      receiver: 'alpha-pay',
      amount: 400,
      currency: 'XOF',
      type: 'TRANSFER',
      externalRef: randomUUID(),
    });
    expect(sent.status).toBe(201);
    expect(
      (await asNewParticipant('GET', '/v1/positions/current')).body,
    ).toMatchObject({ limit: '500000', net: '600' });

    const renamed = await admin.patch(`/v1/admin/participants/${code}`, {
      name: 'Participant e2e renommé',
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe('Participant e2e renommé');

    expect(
      (await risk.post(`/v1/admin/participants/${code}/suspend`)).status,
    ).toBe(200);
    const refused = await asNewParticipant('POST', '/v1/payments', {
      receiver: 'alpha-pay',
      amount: 1,
      currency: 'XOF',
      type: 'TRANSFER',
    });
    expect(refused.status).toBe(403);
    const back = await risk.post(`/v1/admin/participants/${code}/reactivate`);
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ participant: code, status: 'ACTIVE' });
  });
});
