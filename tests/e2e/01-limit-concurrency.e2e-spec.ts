/**
 * Contrôle n°1 du jury : 200 demandes simultanées d'un participant proche de sa
 * limite → la limite n'est jamais dépassée.
 */
import { closeDb, query } from '../support/db';
import { OperatorClient } from '../support/operator-client';
import { ParticipantClient } from '../support/participant-client';
import { waitUntil } from '../support/stack';

describe('01 — limite sous 200 requêtes simultanées', () => {
  afterAll(closeDb);

  it('accepts exactly the 10 payments that fit and refuses the 190 others', async () => {
    const risk = await OperatorClient.as('op-risk');
    const settlement = await OperatorClient.as('op-settlement');
    const alpha = ParticipantClient.for('alpha-pay');
    expect(
      (
        await risk.put('/v1/admin/participants/alpha-pay/limit', {
          limit: 1_000_000,
        })
      ).status,
    ).toBe(200);
    expect((await settlement.post('/v1/admin/cycles/close')).status).toBe(200);

    expect(
      (await alpha.sendPayment({ receiver: 'beta-mobile', amount: 990_000 }))
        .status,
    ).toBe(201);
    expect((await alpha.position()).body).toMatchObject({
      net: '-990000',
      available: '10000',
    });

    const requests = await Promise.all(
      Array.from({ length: 200 }, () =>
        alpha.prepare(
          'POST',
          '/v1/payments',
          {
            receiver: 'beta-mobile',
            amount: 1_000,
            currency: 'XOF',
            type: 'TRANSFER',
          },
          { idempotencyKey: crypto.randomUUID() },
        ),
      ),
    );
    const responses = await Promise.all(requests.map((r) => r.send()));
    const ids = responses.map((r) => r.body.id);

    await waitUntil(
      async () => {
        const [{ n }] = await query(
          `SELECT count(*)::int AS n FROM payments WHERE id = ANY($1) AND status = 'RECEIVED'`,
          [ids],
        );
        return n === 0;
      },
      30_000,
      500,
    );
    const statuses = await query(
      `SELECT status, count(*)::int AS n FROM payments WHERE id = ANY($1) GROUP BY status ORDER BY status`,
      [ids],
    );
    expect(statuses).toEqual([
      { status: 'ACCEPTED', n: 10 },
      { status: 'REJECTED', n: 190 },
    ]);
    expect(
      responses.filter((r) => r.status === 201).length,
    ).toBeLessThanOrEqual(10);
    expect((await alpha.position()).body).toMatchObject({
      limit: '1000000',
      net: '-1000000',
      available: '0',
    });
  });
});
