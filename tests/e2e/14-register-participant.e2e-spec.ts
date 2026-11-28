/**
 * Inscription d'un participant par l'API : client Keycloak (client_id +
 * secret), fiche, solde dans le cycle ouvert. Avec le secret reçu, le
 * participant obtient son jeton (POST /v1/auth/token) et paie tout de suite,
 * sans redémarrage ni clôture.
 */
import { randomUUID } from 'node:crypto';
import { fetchParticipantToken } from '../../tools/participant-token';
import { OperatorClient } from '../support/operator-client';
import { ParticipantClient } from '../support/participant-client';
import { API, http } from '../support/stack';

const code = `e2e-${Date.now().toString(36)}`;
let clientSecret = '';

/** Requête du nouveau participant, avec le jeton obtenu par son secret. */
async function asNewParticipant(method: string, path: string, body?: object) {
  const token = await fetchParticipantToken(API, code, clientSecret);
  return http(method, `${API}${path}`, {
    headers: {
      authorization: `Bearer ${token}`,
      ...(body
        ? {
            'content-type': 'application/json',
            'idempotency-key': randomUUID(),
          }
        : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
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
      clientId: code,
      clientSecret: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      openCycle: { joined: true },
    });
    clientSecret = created.body.clientSecret;
    const wrong = await http('POST', `${API}/v1/auth/token`, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId: code, clientSecret: 'wrong' }),
    });
    expect(wrong.status).toBe(401);
    const again = await admin.post('/v1/admin/participants', body);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ALREADY_EXISTS');

    expect(
      (await viewer.get(`/v1/admin/participants/${code}`)).body,
    ).toMatchObject({ code, webhookUrl: body.webhookUrl });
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
