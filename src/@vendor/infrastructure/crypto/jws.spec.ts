import { generateKeyPairSync } from 'node:crypto';
import {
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

describe('detached JWS (webhook signatures)', () => {
  const switchKey = keyPair('switch-1');
  const other = keyPair('other-1');
  const body = JSON.stringify({ type: 'payment.accepted', amount: 1000 });

  it('verifies a signature made with the switch key', () => {
    const jws = signDetached(body, switchKey.privateJwk);
    expect(jws).toMatch(/^[A-Za-z0-9_-]+\.\.[A-Za-z0-9_-]+$/);
    expect(verifyDetached(jws, body, [switchKey.publicJwk])).toBe(true);
  });

  it('rejects a body altered by a single byte', () => {
    const jws = signDetached(body, switchKey.privateJwk);
    expect(
      verifyDetached(jws, body.replace('1000', '1001'), [switchKey.publicJwk]),
    ).toBe(false);
  });

  it('rejects a signature made with another key', () => {
    const jws = signDetached(body, other.privateJwk);
    expect(verifyDetached(jws, body, [switchKey.publicJwk])).toBe(false);
  });

  it('rejects garbage without throwing', () => {
    expect(verifyDetached('not-a-jws', body, [switchKey.publicJwk])).toBe(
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
