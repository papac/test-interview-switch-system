import { StaticFlagsAdapter } from './static-flags.adapter';

describe('StaticFlagsAdapter', () => {
  it('reads per-participant flags from a compact string', () => {
    const flags = new StaticFlagsAdapter(
      'payment-type.merchant=alpha-pay,beta-mobile;participant.onboarding=delta-wallet',
    );
    expect(
      flags.isEnabled('payment-type.merchant', {
        participantCode: 'beta-mobile',
      }),
    ).toBe(true);
    expect(
      flags.isEnabled('payment-type.merchant', {
        participantCode: 'gamma-bank',
      }),
    ).toBe(false);
    expect(
      flags.isEnabled('settlement.usdc', { participantCode: 'gamma-bank' }),
    ).toBe(false);
  });

  it('treats an empty configuration as everything disabled', () => {
    expect(
      new StaticFlagsAdapter(undefined).isEnabled('participant.onboarding', {
        participantCode: 'delta-wallet',
      }),
    ).toBe(false);
  });
});
