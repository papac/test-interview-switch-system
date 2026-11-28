import { DomainError } from '@vendor/domain';
import {
  InMemoryParticipants,
  participant,
} from '@tests/fakes/in-memory-cycles';
import { IssuedToken, TokenIssuer } from '../ports/token.ports';
import { IssueTokenService } from './issue-token.service';

class FakeIssuer implements TokenIssuer {
  readonly calls: [string, string][] = [];
  async issue(clientId: string, clientSecret: string): Promise<IssuedToken> {
    this.calls.push([clientId, clientSecret]);
    if (clientSecret !== 'good-secret')
      throw new DomainError('UNAUTHENTICATED', 'invalid client credentials');
    return { accessToken: 'jwt', tokenType: 'Bearer', expiresIn: 300 };
  }
}

function setup() {
  const issuer = new FakeIssuer();
  const service = new IssueTokenService(
    new InMemoryParticipants([participant('alpha-pay')]),
    issuer,
  );
  return { issuer, service };
}

describe('IssueTokenService', () => {
  it('gives a participant its JWT for a valid client_id and secret', async () => {
    const { service } = setup();
    await expect(
      service.execute({ clientId: 'alpha-pay', clientSecret: 'good-secret' }),
    ).resolves.toEqual({
      accessToken: 'jwt',
      tokenType: 'Bearer',
      expiresIn: 300,
    });
  });

  it('refuses a wrong secret', async () => {
    const { service } = setup();
    await expect(
      service.execute({ clientId: 'alpha-pay', clientSecret: 'bad' }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('refuses a client that is not a participant, without asking Keycloak', async () => {
    const { issuer, service } = setup();
    await expect(
      service.execute({ clientId: 'switch-api', clientSecret: 'good-secret' }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(issuer.calls).toEqual([]);
  });

  it.each([{}, { clientId: 'alpha-pay' }, { clientId: 1, clientSecret: 'x' }])(
    'rejects a malformed body %j',
    async (body) => {
      const { issuer, service } = setup();
      await expect(service.execute(body as never)).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
      });
      expect(issuer.calls).toEqual([]);
    },
  );
});
