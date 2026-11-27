import { DataSource } from 'typeorm';
import { createDataSource } from '@vendor/infrastructure/database/data-source';

export const TEST_DB_OWNER_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://postgres:postgres@localhost:15432/switch_test';
export const TEST_DB_APP_URL =
  process.env.TEST_DATABASE_APP_URL ??
  'postgres://switch_app:switch_app@localhost:15432/switch_test';

/** Recrée le schéma de la base de test jetable `switch_test` et applique les migrations (rôle propriétaire). */
export async function freshSchema(): Promise<void> {
  if (!TEST_DB_OWNER_URL.endsWith('/switch_test'))
    throw new Error('freshSchema ne s’exécute que sur switch_test');
  const owner = createDataSource(TEST_DB_OWNER_URL, { migrations: true });
  await owner.initialize();
  await owner.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await owner.runMigrations();
  await owner.destroy();
}

export async function appDataSource(
  entities: Function[] = [],
): Promise<DataSource> {
  const ds = createDataSource(TEST_DB_APP_URL, { entities });
  await ds.initialize();
  return ds;
}
