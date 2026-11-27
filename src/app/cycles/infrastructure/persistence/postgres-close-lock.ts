import { DataSource } from 'typeorm';
import { DomainError } from '@vendor/domain';
import { CloseLock } from '../../core/application/ports/close-lock.port';

/**
 * Verrou consultatif Postgres de session sur une connexion dédiée, tenu pendant toute la clôture
 * (les étapes ouvrent leurs propres transactions sur d'autres connexions). Processus tué → connexion fermée → verrou libéré.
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
