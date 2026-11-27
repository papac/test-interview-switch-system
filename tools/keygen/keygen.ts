/**
 * Génère les clés ES256 de développement (switch + participants simulés) au premier démarrage.
 * Aucune clé n'est commitée : elles vivent dans le volume Docker `keys` et sont copiées dans ./.dev-keys
 * pour les tests et la collection Bruno. Idempotent : une clé existante n'est jamais remplacée.
 */
import { createHash, generateKeyPairSync } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const KEY_OWNERS = [
  'switch',
  'alpha-pay',
  'beta-mobile',
  'gamma-bank',
  'delta-wallet',
] as const;

export function generateKeys(keysDir: string, mirrorDir?: string): string[] {
  mkdirSync(keysDir, { recursive: true });
  const created: string[] = [];
  for (const owner of KEY_OWNERS) {
    const privPath = join(keysDir, `${owner}.private.jwk.json`);
    const pubPath = join(keysDir, `${owner}.public.jwk.json`);
    if (!existsSync(privPath)) {
      const { privateKey, publicKey } = generateKeyPairSync('ec', {
        namedCurve: 'P-256',
      });
      const pub = publicKey.export({ format: 'jwk' });
      const kid = `${owner}-${createHash('sha256').update(`${pub.x}${pub.y}`).digest('hex').slice(0, 8)}`;
      writeFileSync(
        privPath,
        JSON.stringify(
          { ...privateKey.export({ format: 'jwk' }), kid, alg: 'ES256' },
          null,
          2,
        ),
        { mode: 0o644 },
      );
      writeFileSync(
        pubPath,
        JSON.stringify({ ...pub, kid, alg: 'ES256', use: 'sig' }, null, 2),
      );
      created.push(owner);
    }
    if (mirrorDir) {
      mkdirSync(mirrorDir, { recursive: true });
      copyFileSync(privPath, join(mirrorDir, `${owner}.private.jwk.json`));
      copyFileSync(pubPath, join(mirrorDir, `${owner}.public.jwk.json`));
    }
  }
  return created;
}

if (require.main === module) {
  const created = generateKeys(
    process.env.KEYS_DIR ?? '/keys',
    process.env.DEV_KEYS_DIR,
  );
  console.log(JSON.stringify({ msg: 'keygen.done', created }));
}
