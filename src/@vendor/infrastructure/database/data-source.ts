import { DataSource } from 'typeorm';
import { Initial1764230400000 } from '@src/database/migrations/1764230400000-initial';

export const MIGRATIONS = [Initial1764230400000];

/**
 * Le schéma est piloté uniquement par migrations SQL explicites (`synchronize: false`).
 * Les entités sont fournies par la racine de composition : le code partagé ne connaît aucune fonctionnalité.
 */
export function createDataSource(
  url: string,
  opts: { entities?: Function[]; migrations?: boolean; poolSize?: number } = {},
): DataSource {
  return new DataSource({
    type: 'postgres',
    url,
    entities: opts.entities ?? [],
    migrations: opts.migrations ? MIGRATIONS : [],
    synchronize: false,
    logging: false,
    extra: { max: opts.poolSize ?? 50 },
  });
}
