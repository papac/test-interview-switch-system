import { devClientSecret } from '../../tools/participant-token';

const ISSUER =
  process.env.KEYCLOAK_ISSUER ?? 'http://localhost:18080/realms/switch';
const TOKEN_URL = `${ISSUER}/protocol/openid-connect/token`;

function claims(jwt: string): Record<string, any> {
  return JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString());
}

function requestToken(clientSecret: string) {
  return fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: 'alpha-pay',
      client_secret: clientSecret,
    }),
  });
}

describe('Keycloak — jeton participant (client credentials, client_id + secret)', () => {
  it('issues a 5-minute token for alpha-pay with its switch roles and the switch audience', async () => {
    const res = await requestToken(devClientSecret('alpha-pay'));
    expect(res.status).toBe(200);
    const c = claims(
      ((await res.json()) as { access_token: string }).access_token,
    );
    expect(c.iss).toBe('http://localhost:18080/realms/switch');
    expect(c.azp).toBe('alpha-pay');
    expect([c.aud].flat()).toContain('switch-api');
    expect(c.resource_access['switch-api'].roles).toEqual(
      expect.arrayContaining([
        'payments:send',
        'payments:cancel',
        'payments:read',
      ]),
    );
    expect(c.exp - c.iat).toBe(300);
  });

  it('refuses a wrong secret', async () => {
    expect((await requestToken('wrong-secret')).status).toBe(401);
  });
});
