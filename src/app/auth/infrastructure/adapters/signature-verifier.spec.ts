import { generateKeyPairSync } from 'node:crypto';
import {
  canonicalString,
  Jwk,
  signDetached,
} from '@vendor/infrastructure/crypto/jws';
import { FixedClock } from '@vendor/domain';
import { SignatureVerifier } from './signature-verifier';

function keyPair(kid: string) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  return {
    priv: { ...(privateKey.export({ format: 'jwk' }) as Jwk), kid },
    pub: { ...(publicKey.export({ format: 'jwk' }) as Jwk), kid },
  };
}

describe('SignatureVerifier', () => {
  const alpha = keyPair('alpha-1');
  const gamma = keyPair('gamma-1');
  const now = new Date('2026-11-27T10:00:00Z');
  const ts = String(Math.floor(now.getTime() / 1000));
  const body = Buffer.from(
    JSON.stringify({ receiver: 'beta-mobile', amount: 1000 }),
  );
  const jwks = async (url: string) => (url === 'alpha-jwks' ? [alpha.pub] : []);
  const verifier = new SignatureVerifier(jwks, new FixedClock(now), 60);

  const request = (
    signer: Jwk,
    overrides: { timestamp?: string; rawBody?: Buffer } = {},
  ) => {
    const timestamp = overrides.timestamp ?? ts;
    const signature = signDetached(
      canonicalString('POST', '/v1/payments', timestamp, 'idem-1', body),
      signer,
    );
    return {
      method: 'POST',
      path: '/v1/payments',
      rawBody: overrides.rawBody ?? body,
      headers: {
        'x-signature': signature,
        'x-timestamp': timestamp,
        'idempotency-key': 'idem-1',
      },
    };
  };

  it('accepts a request signed by the participant', async () => {
    await expect(
      verifier.verify(request(alpha.priv), 'alpha-jwks'),
    ).resolves.toBeUndefined();
  });

  it('rejects a body altered by one byte', async () => {
    const tampered = Buffer.from(body.toString().replace('1000', '1001'));
    await expect(
      verifier.verify(request(alpha.priv, { rawBody: tampered }), 'alpha-jwks'),
    ).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' });
  });

  it('rejects a timestamp older than 60 seconds', async () => {
    await expect(
      verifier.verify(
        request(alpha.priv, { timestamp: String(Number(ts) - 61) }),
        'alpha-jwks',
      ),
    ).rejects.toMatchObject({ code: 'REQUEST_EXPIRED' });
  });

  it('rejects a request signed with another participant key', async () => {
    await expect(
      verifier.verify(request(gamma.priv), 'alpha-jwks'),
    ).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' });
  });

  it('rejects a request without signature', async () => {
    const r = request(alpha.priv);
    await expect(
      verifier.verify({ ...r, headers: { 'x-timestamp': ts } }, 'alpha-jwks'),
    ).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' });
  });
});
