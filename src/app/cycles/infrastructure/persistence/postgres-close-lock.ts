import { DataSource } from 'typeorm';
import { DomainError } from '@vendor/domain';
import { CloseLock } from '../../core/application/ports/close-lock.port';

/**
 * Verrou Postgres (pg_advisory_lock) gardé sur une connexion à part pendant
 * toute la clôture, car chaque étape ouvre ses propres transactions. Si le
 * processus meurt, la connexion se ferme et Postgres libère le verrou.
 */
export class PostgresCloseLock implements CloseLock {
  constructor(private readonly ds: DataSource) {}

  async withCloseLock<T>(fn: () => Promise<T>): Promise<T> {
    const qr = this.ds.createQueryRunner();
    await qr.connect();
    try {
      const [{ locked }] = await qr.query(
        `SELECT pg_try_advisory_lock(hashtextextended('cycle-close', 727274)) AS locked`,
      );
      if (!locked)
        throw new DomainError(
          'CYCLE_CLOSED',
          'a cycle close is already running',
        );
      try {
        return await fn();
      } finally {
        await qr.query(
          `SELECT pg_advisory_unlock(hashtextextended('cycle-close', 727274))`,
        );
      }
    } finally {
      await qr.release();
    }
  }
}
