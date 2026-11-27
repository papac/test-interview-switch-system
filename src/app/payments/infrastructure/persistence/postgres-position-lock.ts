import { DataSource } from 'typeorm';
import {
  currentManager,
  inTransaction,
} from '@vendor/infrastructure/database/typeorm-transaction-runner';
import { PositionLock } from '../../core/application/ports/position-lock.port';

/**
 * Verrous Postgres (pg_advisory_lock) pris sur la connexion de la transaction
 * en cours. Ils sont pris dans l'ordre des identifiants, pour éviter que deux
 * paiements s'attendent mutuellement, et libérés dès que l'écriture Blnk est
 * finie. Si la connexion est perdue (crash), Postgres libère les verrous.
 */
export class PostgresPositionLock implements PositionLock {
  constructor(private readonly ds: DataSource) {}

  async withLock<T>(
    participantIds: string[],
    fn: () => Promise<T>,
  ): Promise<T> {
    if (!inTransaction())
      throw new Error('PositionLock.withLock must run inside a transaction');
    const m = currentManager(this.ds);
    const keys = [...new Set(participantIds)]
      .sort()
      .map((id) => `position:${id}`);
    const taken: string[] = [];
    try {
      for (const k of keys) {
        await m.query(`SELECT pg_advisory_lock(hashtextextended($1, 727274))`, [
          k,
        ]);
        taken.push(k);
      }
      return await fn();
    } finally {
      for (const k of taken.reverse())
        await m.query(
          `SELECT pg_advisory_unlock(hashtextextended($1, 727274))`,
          [k],
        );
    }
  }
}
