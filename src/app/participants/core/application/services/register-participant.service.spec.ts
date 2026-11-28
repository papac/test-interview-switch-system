import { DomainError } from '@vendor/domain';
import {
  InMemoryParticipants,
  participant,
} from '@tests/fakes/in-memory-cycles';
import {
  IdentityProviderAdmin,
  ParticipantClientSpec,
} from '../ports/identity-provider.port';
import { RegisterParticipantService } from './register-participant.service';

class RecordingIdentityProvider implements IdentityProviderAdmin {
  readonly clients: ParticipantClientSpec[] = [];
  failWith?: Error;
  async createParticipantClient(spec: ParticipantClientSpec) {
    if (this.failWith) throw this.failWith;
    this.clients.push(spec);
    return { clientSecret: `secret-of-${spec.clientId}` };
  }
}

const input = {
  code: 'epsilon-pay',
  name: 'Epsilon Pay (simulé)',
  type: 'FINTECH',
  webhookUrl: 'http://participant-sim:4000/webhooks/epsilon-pay',
};

function setup() {
  const directory = new InMemoryParticipants([participant('alpha-pay')]);
  const idp = new RecordingIdentityProvider();
  return {
    directory,
    idp,
    service: new RegisterParticipantService(directory, idp, 1_000_000n),
  };
}

describe('RegisterParticipantService', () => {
  it('crée le client Keycloak puis le participant, et renvoie son secret ; soumis par défaut au flag d’onboarding', async () => {
    const { directory, idp, service } = setup();

    const { participant: p, clientSecret } = await service.execute(input);

    expect(idp.clients).toEqual([
      { clientId: 'epsilon-pay', name: 'Epsilon Pay (simulé)' },
    ]);
    expect(clientSecret).toBe('secret-of-epsilon-pay');
    expect(p.toProps()).toMatchObject({
      code: 'epsilon-pay',
      keycloakClientId: 'epsilon-pay',
      status: 'ACTIVE',
      type: 'FINTECH',
      exposureLimit: 1_000_000n,
      onboardingGated: true,
      webhookUrl: input.webhookUrl,
    });
    expect(await directory.findByCode('epsilon-pay')).not.toBeNull();
  });

  it('accepte une limite et onboardingGated=false', async () => {
    const { service } = setup();
    const { participant: p } = await service.execute({
      ...input,
      exposureLimit: 250_000,
      onboardingGated: false,
    });
    expect(p.exposureLimit).toBe(250_000n);
    expect(p.onboardingGated).toBe(false);
  });

  it('refuse un code déjà pris, sans toucher à Keycloak', async () => {
    const { idp, service } = setup();
    await expect(
      service.execute({ ...input, code: 'alpha-pay' }),
    ).rejects.toMatchObject({ code: 'ALREADY_EXISTS' });
    expect(idp.clients).toEqual([]);
  });

  it.each([
    [{ code: 'A' }, 'code'],
    [{ code: 'positions' }, 'code'],
    [{ name: ' ' }, 'name'],
    [{ type: 'CRYPTO' }, 'type'],
    [{ webhookUrl: 'pas une url' }, 'webhookUrl'],
    [{ exposureLimit: 0 }, 'exposureLimit'],
    [{ exposureLimit: 1.5 }, 'exposureLimit'],
  ])('refuse une entrée invalide %j', async (override, field) => {
    const { idp, service } = setup();
    const err = await service
      .execute({ ...input, ...override } as never)
      .catch((e) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect(err.code).toBe('VALIDATION_FAILED');
    expect(err.message).toContain(field);
    expect(idp.clients).toEqual([]);
  });

  it('n’enregistre rien si Keycloak échoue : on peut réessayer', async () => {
    const { directory, idp, service } = setup();
    idp.failWith = new DomainError('AUTH_UNAVAILABLE', 'keycloak down');
    await expect(service.execute(input)).rejects.toMatchObject({
      code: 'AUTH_UNAVAILABLE',
    });
    expect(await directory.findByCode('epsilon-pay')).toBeNull();

    idp.failWith = undefined;
    await service.execute(input);
    expect(await directory.findByCode('epsilon-pay')).not.toBeNull();
  });
});
