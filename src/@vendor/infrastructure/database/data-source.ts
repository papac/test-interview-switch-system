import { DataSource } from 'typeorm';
import { Initial1764230400000 } from '@src/database/migrations/1764230400000-initial';
import { DropParticipantJwksUrl1764316800000 } from '@src/database/migrations/1764316800000-drop-participant-jwks-url';

export const MIGRATIONS = [
  Initial1764230400000,
  DropParticipantJwksUrl1764316800000,
];

/**
 * Le schéma de la base ne change que par des migrations SQL écrites à la main
 * (`synchronize: false`). La liste des entités vient du module racine : ce code
 * commun ne connaît aucune fonctionnalité.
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
