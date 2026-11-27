import { readFileSync } from 'node:fs';
import { Jwk, publicJwkOf } from '@vendor/infrastructure/crypto/jws';

export type SwitchKey = { privateJwk: Jwk; publicJwk: Jwk; kid: string };

export const SWITCH_KEY = Symbol('SWITCH_KEY');

/**
 * Clé ES256 du switch : authentifie le switch auprès de Keycloak (introspection, private_key_jwt)
 * et signe les webhooks. En production : KMS/HSM ; ici, fichier généré par `keygen` (ADR-002).
 */
export function loadSwitchKey(path: string): SwitchKey {
  const privateJwk = JSON.parse(readFileSync(path, 'utf8')) as Jwk;
  return {
    privateJwk,
    publicJwk: publicJwkOf(privateJwk),
    kid: privateJwk.kid,
  };
}
