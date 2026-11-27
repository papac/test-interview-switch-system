import { Pool } from 'pg';

const pool = new Pool({
  connectionString:
    process.env.E2E_DATABASE_URL ??
    'postgres://postgres:postgres@localhost:15432/switch',
  max: 4,
});

/**
 * Lit directement la base du switch pour vérifier les résultats des tests de
 * bout en bout.
 */
export async function query<T = any>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return (await pool.query(sql, params)).rows as T[];
}

export async function closeDb(): Promise<void> {
  await pool.end();
}
