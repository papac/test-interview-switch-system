import { DynamicModule, Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { ScheduleModule } from '@nestjs/schedule';
import { AuditController, AuditModule } from '@app/audit';
import { AuthController, AuthModule } from '@app/auth';
import {
  AdminCyclesController,
  AdminLimitsController,
  CyclesModule,
  PositionsController,
} from '@app/cycles';
import {
  AdminOutboxController,
  EventsController,
  NotificationsModule,
} from '@app/notifications';
import {
  AdminPaymentsController,
  PaymentsController,
  PaymentsModule,
  RecoveryWorker,
} from '@app/payments';
import {
  AdminParticipantsController,
  ParticipantOrmEntity,
  ParticipantsModule,
} from '@app/participants';
import { AppConfig } from '@vendor/infrastructure/config/config';
import { DatabaseModule } from '@vendor/infrastructure/database/database.module';
import { HealthController } from '@vendor/interface/controllers/health.controller';
import { JwksController } from '@vendor/interface/controllers/jwks.controller';
import { LoggerModule } from '@vendor/infrastructure/adapters/logger/logger.module';
import { SharedInfrastructureModule } from '@vendor/infrastructure/vendor.module';
import { ClearingModule } from './clearing.module';
import { StartupService } from './startup.service';

export type ProcessRole = 'api' | 'notifier' | 'cycles';

/**
 * Module racine. Choisit les fonctionnalités à charger selon le processus lancé
 * : API, notifier ou cycles.
 */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig, role: ProcessRole): DynamicModule {
    const entities = [ParticipantOrmEntity];
    const controllers =
      role === 'api'
        ? [
            HealthController,
            JwksController,
            AuthController,
            AuditController,
            AdminCyclesController,
            EventsController,
            AdminOutboxController,
            PaymentsController,
            AdminPaymentsController,
            PositionsController,
            // Avant AdminParticipantsController : GET positions doit passer
            // avant GET :code.
            AdminLimitsController,
            AdminParticipantsController,
          ]
        : [HealthController];
    return {
      module: AppModule,
      imports: [
        CqrsModule.forRoot(),
        ...(role === 'cycles' ? [ScheduleModule.forRoot()] : []),
        LoggerModule.forRoot(config),
        SharedInfrastructureModule.forRoot(config),
        DatabaseModule.forRoot(config.databaseUrl, entities),
        AuditModule,
        AuthModule,
        ParticipantsModule,
        CyclesModule,
        NotificationsModule.forRoot({ worker: role === 'notifier' }),
        PaymentsModule,
        ClearingModule.forRoot({ scheduler: role === 'cycles' }),
      ],
      controllers,
      providers: [
        StartupService,
        ...(role === 'cycles' ? [RecoveryWorker] : []),
      ],
    };
  }
}
