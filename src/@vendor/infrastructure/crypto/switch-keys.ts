import { readFileSync } from 'node:fs';
import { Jwk, publicJwkOf } from '@vendor/infrastructure/crypto/jws';

export type SwitchKey = { privateJwk: Jwk; publicJwk: Jwk; kid: string };

export const SWITCH_KEY = Symbol('SWITCH_KEY');

/**
 * Clé ES256 du switch. Elle sert à s'authentifier auprès de Keycloak et à
 * signer les webhooks. En production, elle serait dans un KMS ou un HSM ; ici,
 * c'est un fichier généré par `keygen`.
 */
export function loadSwitchKey(path: string): SwitchKey {
  const privateJwk = JSON.parse(readFileSync(path, 'utf8')) as Jwk;
  return {
    privateJwk,
    publicJwk: publicJwkOf(privateJwk),
    kid: privateJwk.kid,
  };
}
