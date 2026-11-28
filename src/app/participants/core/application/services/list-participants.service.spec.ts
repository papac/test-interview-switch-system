import {
  InMemoryParticipants,
  participant,
} from '@tests/fakes/in-memory-cycles';
import { ListParticipantsService } from './list-participants.service';

describe('ListParticipantsService', () => {
  it('liste tous les participants, suspendus compris, triés par code', async () => {
    const directory = new InMemoryParticipants([
      participant('gamma-bank', { name: 'Gamma Bank', type: 'BANK' }),
      participant('alpha-pay', { name: 'Alpha Pay' }),
      participant('delta-wallet', {
        status: 'SUSPENDED',
        onboardingGated: true,
        exposureLimit: 500_000n,
      }),
    ]);

    const items = await new ListParticipantsService(directory).execute();

    expect(items.map((p) => p.code)).toEqual([
      'alpha-pay',
      'delta-wallet',
      'gamma-bank',
    ]);
    expect(items[0]).toEqual({
      code: 'alpha-pay',
      name: 'Alpha Pay',
      type: 'FINTECH',
      status: 'ACTIVE',
      exposureLimit: '1000000',
      onboardingGated: false,
      webhookUrl: 'http://sim/webhooks/alpha-pay',
      jwksUrl: 'http://sim/participants/alpha-pay/jwks',
    });
    expect(items[1]).toMatchObject({
      status: 'SUSPENDED',
      exposureLimit: '500000',
      onboardingGated: true,
    });
  });
});
