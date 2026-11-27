import { fetchParticipantToken } from '../../tools/participant-sim/signing';

const ISSUER =
  process.env.KEYCLOAK_ISSUER ?? 'http://localhost:18080/realms/switch';
const TOKEN_URL = `${ISSUER}/protocol/openid-connect/token`;

function claims(jwt: string): Record<string, any> {
  return JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString());
}

describe('Keycloak — jeton participant (client credentials + private_key_jwt)', () => {
  it('issues a 5-minute token for alpha-pay with its switch roles and the switch audience', async () => {
    const token = await fetchParticipantToken('alpha-pay', {
      tokenUrl: TOKEN_URL,
      issuer: ISSUER,
      keysDir: '.dev-keys',
    });
    const c = claims(token);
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
});
