import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { JwtVerifier } from './jwt-verifier';

const ISSUER = 'http://localhost:18080/realms/switch';

describe('JwtVerifier', () => {
  let sign: (claims: Record<string, unknown>, exp?: string) => Promise<string>;
  let verifier: JwtVerifier;

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'kc-1', alg: 'RS256' };
    verifier = new JwtVerifier(
      createLocalJWKSet({ keys: [jwk] }),
      ISSUER,
      'switch-api',
    );
    sign = (claims, exp = '5m') =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'kc-1' })
        .setIssuer(ISSUER)
        .setIssuedAt()
        .setExpirationTime(exp)
        .sign(privateKey);
  });

  it('accepts a token from the realm for the switch audience', async () => {
    const claims = await verifier.verify(
      await sign({ aud: ['switch-api', 'account'], azp: 'alpha-pay' }),
    );
    expect(claims.azp).toBe('alpha-pay');
  });

  it('rejects a token for another audience', async () => {
    await expect(
      verifier.verify(await sign({ aud: 'account' })),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('rejects an expired token', async () => {
    await expect(
      verifier.verify(await sign({ aud: 'switch-api' }, '-1m')),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
