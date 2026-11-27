import { generateKeyPairSync } from 'node:crypto';
import {
  canonicalString,
  Jwk,
  signCompactJwt,
  signDetached,
  verifyCompactJwt,
  verifyDetached,
} from '@vendor/infrastructure/crypto/jws';

function keyPair(kid: string): { privateJwk: Jwk; publicJwk: Jwk } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  return {
    privateJwk: {
      ...(privateKey.export({ format: 'jwk' }) as Jwk),
      kid,
      alg: 'ES256',
    },
    publicJwk: {
      ...(publicKey.export({ format: 'jwk' }) as Jwk),
      kid,
      alg: 'ES256',
    },
  };
}

describe('detached JWS request signatures', () => {
  const alpha = keyPair('alpha-pay-1');
  const gamma = keyPair('gamma-bank-1');
  const body = JSON.stringify({ receiver: 'beta-mobile', amount: 1000 });
  const canonical = canonicalString(
    'post',
    '/v1/payments',
    '1764237600',
    'idem-1',
    body,
  );

  it('builds the canonical string with an upper-cased method and a body digest', () => {
    expect(canonical.split('\n')).toEqual([
      'POST',
      '/v1/payments',
      '1764237600',
      'idem-1',
      expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    ]);
  });

  it('verifies a signature made with the participant key', () => {
    const jws = signDetached(canonical, alpha.privateJwk);
    expect(jws).toMatch(/^[A-Za-z0-9_-]+\.\.[A-Za-z0-9_-]+$/);
    expect(verifyDetached(jws, canonical, [alpha.publicJwk])).toBe(true);
  });

  it('rejects a body altered by a single byte', () => {
    const jws = signDetached(canonical, alpha.privateJwk);
    const tampered = canonicalString(
      'POST',
      '/v1/payments',
      '1764237600',
      'idem-1',
      body.replace('1000', '1001'),
    );
    expect(verifyDetached(jws, tampered, [alpha.publicJwk])).toBe(false);
  });

  it('rejects a signature made with another participant key', () => {
    const jws = signDetached(canonical, gamma.privateJwk);
    expect(verifyDetached(jws, canonical, [alpha.publicJwk])).toBe(false);
  });

  it('rejects garbage without throwing', () => {
    expect(verifyDetached('not-a-jws', canonical, [alpha.publicJwk])).toBe(
      false,
    );
  });
});

describe('compact JWT', () => {
  it('signs and verifies claims', () => {
    const k = keyPair('switch-1');
    const jwt = signCompactJwt({ iss: 'alpha-pay', aud: 'x' }, k.privateJwk);
    expect(verifyCompactJwt(jwt, [k.publicJwk])).toMatchObject({
      iss: 'alpha-pay',
      aud: 'x',
    });
  });
});
