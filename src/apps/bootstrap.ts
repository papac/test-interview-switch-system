import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppConfig, loadConfig } from '../shared/infrastructure/config/config';
import { createDataSource } from '../shared/infrastructure/database/data-source';
import { ProblemFilter } from '../shared/infrastructure/http/problem.filter';
import { AppModule, ProcessRole } from './app.module';

/** Applique les migrations avec le rôle propriétaire (le rôle applicatif n'a pas le droit de modifier le schéma). */
export async function runMigrations(config: AppConfig): Promise<void> {
  const ds = createDataSource(config.migrationsDatabaseUrl, { migrations: true, poolSize: 1 });
  await ds.initialize();
  try {
    await ds.query(`SELECT pg_advisory_lock(727274)`);
    await ds.runMigrations({ transaction: 'each' });
    await ds.query(`SELECT pg_advisory_unlock(727274)`);
  } finally {
    await ds.destroy();
  }
}

export async function createApp(role: ProcessRole): Promise<{ app: INestApplication; config: AppConfig }> {
  const config = loadConfig();
  if (role === 'api') await runMigrations(config);
  const app = await NestFactory.create(AppModule.forRoot(config, role), { rawBody: true, bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.useGlobalFilters(new ProblemFilter());
  app.enableShutdownHooks();
  return { app, config };
}
