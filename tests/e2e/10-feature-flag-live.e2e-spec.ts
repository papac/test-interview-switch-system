/**
 * Démonstration : couper une fonctionnalité en direct, sans redéploiement, par
 * environnement et par participant.
 */
import { ParticipantClient } from '../support/participant-client';
import { containerStartedAt, waitUntil } from '../support/stack';
import { freshCycle } from '../support/cycle';

const UNLEASH = process.env.UNLEASH_URL ?? 'http://localhost:14242';
const ADMIN = '*:*.dev-unleash-admin-token';
const toggle = (state: 'on' | 'off') =>
  fetch(
    `${UNLEASH}/api/admin/projects/default/features/payment-type.merchant/environments/development/${state}`,
    { method: 'POST', headers: { authorization: ADMIN } },
  );

describe('10 — feature flag en direct', () => {
  beforeAll(freshCycle);
  afterAll(async () => {
    await toggle('on');
  });

  it('disables MERCHANT payments for alpha-pay within seconds, keeps TRANSFER, and restores it — no restart', async () => {
    const alpha = ParticipantClient.for('alpha-pay');
    const gamma = ParticipantClient.for('gamma-bank');
    const startedAt = containerStartedAt('switch-api');

    await waitUntil(
      async () =>
        (
          await alpha.sendPayment({
            receiver: 'beta-mobile',
            amount: 10,
            type: 'MERCHANT',
          })
        ).status === 201,
      15_000,
      1_000,
    );
    expect(
      (
        await gamma.sendPayment({
          receiver: 'beta-mobile',
          amount: 10,
          type: 'MERCHANT',
        })
      ).body.code,
    ).toBe('FEATURE_DISABLED');

    expect((await toggle('off')).status).toBeLessThan(300);
    const disabled = await waitUntil(
      async () => {
        const r = await alpha.sendPayment({
          receiver: 'beta-mobile',
          amount: 10,
          type: 'MERCHANT',
        });
        return r.status === 403 ? r : undefined;
      },
      7_000,
      500,
    );
    expect(disabled.body.code).toBe('FEATURE_DISABLED');
    expect(
      (await alpha.sendPayment({ receiver: 'beta-mobile', amount: 10 })).status,
    ).toBe(201);

    expect((await toggle('on')).status).toBeLessThan(300);
    await waitUntil(
      async () =>
        (
          await alpha.sendPayment({
            receiver: 'beta-mobile',
            amount: 10,
            type: 'MERCHANT',
          })
        ).status === 201,
      7_000,
      500,
    );
    expect(containerStartedAt('switch-api')).toBe(startedAt);
  });
});
