import { DomainError } from '../../../shared/kernel';
import { Participant } from './participant';

const props = {
  id: '018f0000-0000-7000-8000-000000000001',
  code: 'alpha-pay',
  name: 'Alpha Pay',
  type: 'FINTECH' as const,
  keycloakClientId: 'alpha-pay',
  status: 'ACTIVE' as const,
  webhookUrl: 'http://participant-sim:4000/webhooks/alpha-pay',
  jwksUrl: 'http://participant-sim:4000/participants/alpha-pay/jwks',
  exposureLimit: 1_000_000n,
  onboardingGated: false,
};

describe('Participant', () => {
  it('can send while active and not after suspension', () => {
    const p = Participant.restore(props);
    expect(p.canSend()).toBe(true);
    p.suspend();
    expect(p.canSend()).toBe(false);
    expect(p.status).toBe('SUSPENDED');
  });

  it('suspending twice is harmless', () => {
    const p = Participant.restore(props);
    p.suspend();
    expect(() => p.suspend()).not.toThrow();
  });

  it('refuses a non-positive exposure limit', () => {
    const p = Participant.restore(props);
    expect(() => p.changeLimit(0n)).toThrow(DomainError);
    p.changeLimit(2_000_000n);
    expect(p.exposureLimit).toBe(2_000_000n);
  });
});
