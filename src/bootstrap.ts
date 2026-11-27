import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppConfig, loadConfig } from '@vendor/infrastructure/config/config';
import { ProblemFilter } from '@vendor/interface/filters/problem.filter';
import { AppModule, ProcessRole } from './app.module';
import { runMigrations } from './database/migrator';

export async function createApp(
  role: ProcessRole,
): Promise<{ app: INestApplication; config: AppConfig }> {
  const config = loadConfig();
  if (role === 'api') await runMigrations(config);
  const app = await NestFactory.create(AppModule.forRoot(config, role), {
    rawBody: true,
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  app.useGlobalFilters(new ProblemFilter());
  app.enableShutdownHooks();
  return { app, config };
}
