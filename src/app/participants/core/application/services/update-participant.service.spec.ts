import {
  InMemoryParticipants,
  participant,
} from '@tests/fakes/in-memory-cycles';
import {
  IdentityProviderAdmin,
  ParticipantClientSpec,
} from '../ports/identity-provider.port';
import {
  ReactivateParticipantService,
  UpdateParticipantService,
} from './update-participant.service';

class RecordingIdentityProvider implements IdentityProviderAdmin {
  readonly clients: ParticipantClientSpec[] = [];
  async upsertParticipantClient(spec: ParticipantClientSpec) {
    this.clients.push(spec);
  }
}

describe('UpdateParticipantService', () => {
  it('change le webhook sans toucher à Keycloak', async () => {
    const directory = new InMemoryParticipants([participant('alpha-pay')]);
    const idp = new RecordingIdentityProvider();
    const p = await new UpdateParticipantService(directory, idp).execute(
      'alpha-pay',
      { webhookUrl: 'https://alpha.example/hooks' },
    );
    expect(p.webhookUrl).toBe('https://alpha.example/hooks');
    expect(idp.clients).toEqual([]);
    expect((await directory.findByCode('alpha-pay'))!.webhookUrl).toBe(
      'https://alpha.example/hooks',
    );
  });

  it('reporte le nom et l’adresse de la clé publique dans Keycloak', async () => {
    const directory = new InMemoryParticipants([participant('alpha-pay')]);
    const idp = new RecordingIdentityProvider();
    await new UpdateParticipantService(directory, idp).execute('alpha-pay', {
      name: 'Alpha Pay SA',
      jwksUrl: 'https://alpha.example/jwks',
    });
    expect(idp.clients).toEqual([
      {
        clientId: 'alpha-pay',
        name: 'Alpha Pay SA',
        jwksUrl: 'https://alpha.example/jwks',
      },
    ]);
  });

  it('refuse un corps vide, une URL invalide ou un participant inconnu', async () => {
    const directory = new InMemoryParticipants([participant('alpha-pay')]);
    const service = new UpdateParticipantService(
      directory,
      new RecordingIdentityProvider(),
    );
    await expect(service.execute('alpha-pay', {})).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(
      service.execute('alpha-pay', { jwksUrl: 'nope' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      service.execute('inconnu', { name: 'x' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('ReactivateParticipantService', () => {
  it('remet un participant suspendu en ACTIVE', async () => {
    const directory = new InMemoryParticipants([
      participant('alpha-pay', { status: 'SUSPENDED' }),
    ]);
    const p = await new ReactivateParticipantService(directory).execute(
      'alpha-pay',
    );
    expect(p.status).toBe('ACTIVE');
    expect((await directory.findByCode('alpha-pay'))!.canSend()).toBe(true);
  });
});
