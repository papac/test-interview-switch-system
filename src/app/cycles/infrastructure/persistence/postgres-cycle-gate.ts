import { DataSource } from 'typeorm';
import { currentManager } from '@vendor/infrastructure/database/typeorm-transaction-runner';
import { DomainError } from '@vendor/domain';
import { TransactionRunner } from '@vendor/domain/ports';
import { CycleGate } from '../../core/application/ports/cycle-gate.port';
import { Cycle, CycleStatus } from '../../core/domain/entities/cycle.entity';
import { toCycle } from './repositories/cycle.repository';

/**
 * Verrou de cycle posé sur la ligne de la table `cycles` : FOR SHARE pour
 * écrire un paiement, FOR UPDATE pour la bascule de clôture. La transaction
 * reste ouverte pendant l'appel à Blnk, pour qu'aucun paiement ne soit écrit
 * dans un cycle après sa bascule. Ce lien avec la base est un choix volontaire
 * (voir ADR-001).
 */
export class PostgresCycleGate implements CycleGate {
  constructor(
    private readonly ds: DataSource,
    private readonly runner: TransactionRunner,
  ) {}

  withCycle<T>(
    cycleId: string | 'OPEN',
    allowed: CycleStatus[],
    fn: (cycle: Cycle) => Promise<T>,
  ): Promise<T> {
    return this.runner.run(async () => {
      const cycle = await this.lockShared(cycleId);
      if (!cycle || !allowed.includes(cycle.status)) {
        throw new DomainError(
          'CYCLE_CLOSED',
          cycle ? `cycle ${cycle.seq} is ${cycle.status}` : 'no open cycle',
        );
      }
      return fn(cycle);
    });
  }

  withExclusiveCycle<T>(
    cycleId: string,
    fn: (cycle: Cycle) => Promise<T>,
  ): Promise<T> {
    return this.runner.run(async () => {
      const rows = await currentManager(this.ds).query(
        `SELECT * FROM cycles WHERE id = $1 FOR UPDATE`,
        [cycleId],
      );
      if (!rows[0])
        throw new DomainError('NOT_FOUND', `cycle ${cycleId} not found`);
      return fn(toCycle(rows[0]));
    });
  }

  private async lockShared(cycleId: string | 'OPEN'): Promise<Cycle | null> {
    const m = currentManager(this.ds);
    if (cycleId !== 'OPEN') {
      const rows = await m.query(
        `SELECT * FROM cycles WHERE id = $1 FOR SHARE`,
        [cycleId],
      );
      return rows[0] ? toCycle(rows[0]) : null;
    }
    // Pendant une bascule, le cycle attendu n'est plus OPEN au moment où on
    // obtient le verrou : on relit la table pour trouver le nouveau cycle
    // ouvert.
    for (let attempt = 0; attempt < 3; attempt++) {
      const rows = await m.query(
        `SELECT * FROM cycles WHERE status = 'OPEN' LIMIT 1 FOR SHARE`,
      );
      if (rows[0]) return toCycle(rows[0]);
    }
    return null;
  }
}
