import { DynamicModule, Module } from '@nestjs/common';
import { AuditController, AuditModule } from '../features/audit';
import { AuthModule } from '../features/auth';
import { AdminCyclesController, CyclesModule } from '../features/cycles';
import { ParticipantOrmEntity, ParticipantsModule } from '../features/participants';
import { AppConfig } from '../shared/infrastructure/config/config';
import { DatabaseModule } from '../shared/infrastructure/database/database.module';
import { HealthController } from '../shared/infrastructure/http/health.controller';
import { JwksController } from '../shared/infrastructure/http/jwks.controller';
import { LoggerModule } from '../shared/infrastructure/logger/logger.module';
import { SharedInfrastructureModule } from '../shared/infrastructure/shared.module';
import { StartupService } from './startup.service';

export type ProcessRole = 'api' | 'notifier' | 'cycles';

/** Racine de composition : assemble les fonctionnalités selon le processus (API, notifier, cycles). */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig, role: ProcessRole): DynamicModule {
    const entities = [ParticipantOrmEntity];
    const controllers = role === 'api' ? [HealthController, JwksController, AuditController, AdminCyclesController] : [HealthController];
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot(config),
        SharedInfrastructureModule.forRoot(config),
        DatabaseModule.forRoot(config.databaseUrl, entities),
        AuditModule,
        AuthModule,
        ParticipantsModule,
        CyclesModule,
      ],
      controllers,
      providers: [StartupService],
    };
  }
}
