import { DataSource } from 'typeorm';
import {
  currentManager,
  inTransaction,
} from '@vendor/infrastructure/database/typeorm-transaction-runner';
import { PositionLock } from '../../core/application/ports/position-lock.port';

/**
 * Verrous consultatifs Postgres de session (pg_advisory_lock), pris dans l'ordre des identifiants (pas
 * d'interblocage) sur la connexion de la transaction courante, et libérés dès la fin de l'écriture ledger :
 * la section sérialisée se limite au temps de service de Blnk. Connexion perdue (crash) → verrous libérés par Postgres.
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
