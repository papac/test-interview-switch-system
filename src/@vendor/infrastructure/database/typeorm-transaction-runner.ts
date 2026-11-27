import { AsyncLocalStorage } from 'node:async_hooks';
import { DataSource, EntityManager } from 'typeorm';
import { TransactionRunner } from '@vendor/domain/ports';

const storage = new AsyncLocalStorage<EntityManager>();

/**
 * Renvoie le manager de la transaction en cours, ou le manager normal s'il n'y
 * a pas de transaction.
 */
export function currentManager(ds: DataSource): EntityManager {
  return storage.getStore() ?? ds.manager;
}

export function inTransaction(): boolean {
  return storage.getStore() !== undefined;
}

export class TypeOrmTransactionRunner implements TransactionRunner {
  constructor(private readonly ds: DataSource) {}

  run<T>(fn: () => Promise<T>): Promise<T> {
    if (storage.getStore()) return fn();
    return this.ds.transaction((manager) => storage.run(manager, fn));
  }
}
