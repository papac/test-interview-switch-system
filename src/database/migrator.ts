import { AppConfig } from '@vendor/infrastructure/config/config';
import { createDataSource } from '@vendor/infrastructure/database/data-source';

/**
 * Applique les migrations avec le rôle propriétaire : le rôle de l'application
 * n'a pas le droit de changer le schéma.
 */
export async function runMigrations(config: AppConfig): Promise<void> {
  const ds = createDataSource(config.migrationsDatabaseUrl, {
    migrations: true,
    poolSize: 1,
  });
  await ds.initialize();
  try {
    await ds.query(`SELECT pg_advisory_lock(727274)`);
    await ds.runMigrations({ transaction: 'each' });
    await ds.query(`SELECT pg_advisory_unlock(727274)`);
  } finally {
    await ds.destroy();
  }
}
