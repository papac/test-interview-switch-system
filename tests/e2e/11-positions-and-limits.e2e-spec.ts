/**
 * Positions lues dans Blnk, et limite modifiée en direct par un opérateur
 * ops-risk.
 */
import { OperatorClient } from '../support/operator-client';
import { ParticipantClient } from '../support/participant-client';

describe('11 — positions et limites', () => {
  let risk: OperatorClient;
  afterAll(async () => {
    await risk?.put('/v1/admin/participants/alpha-pay/limit', {
      limit: 1_000_000,
    });
  });

  it('reports the net position from the ledger and enforces a lowered limit immediately', async () => {
    risk = await OperatorClient.as('op-risk');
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
      (await alpha.sendPayment({ receiver: 'beta-mobile', amount: 300_000 }))
        .status,
    ).toBe(201);
    const position = await alpha.position();
    expect(position.status).toBe(200);
    expect(position.body).toMatchObject({
      limit: '1000000',
      net: '-300000',
      available: '700000',
    });
    const seenByOperator = await risk.get(
      '/v1/admin/participants/alpha-pay/position',
    );
    expect(seenByOperator.status).toBe(200);
    expect(seenByOperator.body).toMatchObject({
      participant: 'alpha-pay',
      cycle: position.body.cycle,
      limit: '1000000',
      net: '-300000',
      available: '700000',
    });

    const lowered = await risk.put('/v1/admin/participants/alpha-pay/limit', {
      limit: 200_000,
    });
    expect(lowered.body).toMatchObject({
      participant: 'alpha-pay',
      limit: '200000',
    });
    expect((await alpha.position()).body).toMatchObject({
      limit: '200000',
      net: '-300000',
      available: '-100000',
    });

    const refused = await alpha.sendPayment({
      receiver: 'beta-mobile',
      amount: 1,
    });
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('EXPOSURE_LIMIT_EXCEEDED');
  });

  it('refuses limit changes to operators without the ops-risk role', async () => {
    const viewer = await OperatorClient.as('op-viewer');
    expect(
      (await viewer.put('/v1/admin/participants/alpha-pay/limit', { limit: 5 }))
        .status,
    ).toBe(403);
  });
});
