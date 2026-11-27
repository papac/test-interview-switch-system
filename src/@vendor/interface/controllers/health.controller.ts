import { Controller, Get, HttpException, Inject } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { APP_CONFIG, AppConfig } from '@vendor/infrastructure/config/config';
import { DATA_SOURCE } from '@vendor/infrastructure/database/database.module';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(DATA_SOURCE) private readonly ds: DataSource,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    const checks: Record<string, boolean> = {};
    checks.postgres = await this.ds.query('SELECT 1').then(
      () => true,
      () => false,
    );
    checks.blnk = await fetch(`${this.cfg.blnkUrl}/health`, {
      signal: AbortSignal.timeout(2000),
    }).then(
      (r) => r.ok,
      () => false,
    );
    if (Object.values(checks).some((ok) => !ok))
      throw new HttpException({ status: 'unavailable', checks }, 503);
    return { status: 'ok', checks };
  }
}
