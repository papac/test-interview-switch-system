import { UnleashFlagsAdapter } from './unleash-flags.adapter';

describe('UnleashFlagsAdapter', () => {
  it('returns false for every flag when Unleash is unreachable, without throwing', async () => {
    const flags = new UnleashFlagsAdapter({
      url: 'http://127.0.0.1:1/api',
      token: 'none',
      appName: 'test',
      refreshIntervalMs: 60_000,
    });
    await new Promise((r) => setTimeout(r, 300));
    expect(
      flags.isEnabled('payment-type.merchant', {
        participantCode: 'alpha-pay',
      }),
    ).toBe(false);
    expect(
      flags.isEnabled('participant.onboarding', {
        participantCode: 'delta-wallet',
      }),
    ).toBe(false);
    expect(
      flags.isEnabled('settlement.usdc', { participantCode: 'gamma-bank' }),
    ).toBe(false);
    flags.destroy();
  });
});
