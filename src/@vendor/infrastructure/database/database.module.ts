import { DynamicModule, Global, Module } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TRANSACTION_RUNNER } from '@vendor/domain/ports';
import { createDataSource } from '@vendor/infrastructure/database/data-source';
import { TypeOrmTransactionRunner } from '@vendor/infrastructure/database/typeorm-transaction-runner';

export const DATA_SOURCE = Symbol('DATA_SOURCE');

/** Fournit la DataSource TypeORM (rôle applicatif) et le runner transactionnel à toutes les fonctionnalités. */
@Global()
@Module({})
export class DatabaseModule {
  static forRoot(
    url: string,
    entities: Function[],
    poolSize?: number,
  ): DynamicModule {
    return {
      module: DatabaseModule,
      providers: [
        {
          provide: DATA_SOURCE,
          useFactory: async () => {
            const ds = createDataSource(url, { entities, poolSize });
            return ds.initialize();
          },
        },
        {
          provide: TRANSACTION_RUNNER,
          useFactory: (ds: DataSource) => new TypeOrmTransactionRunner(ds),
          inject: [DATA_SOURCE],
        },
      ],
      exports: [DATA_SOURCE, TRANSACTION_RUNNER],
    };
  }
}
