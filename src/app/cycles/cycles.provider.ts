import { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { APP_CONFIG, AppConfig } from '@vendor/infrastructure/config/config';
import { DATA_SOURCE } from '@vendor/infrastructure/database/database.module';
import { Clock, CLOCK } from '@vendor/domain';
import {
  LEDGER,
  LedgerPort,
  LOGGER,
  LoggerPort,
  TRANSACTION_RUNNER,
  TransactionRunner,
} from '@vendor/domain/ports';
import { AdjustLimitService } from './core/application/services/adjust-limit.service';
import {
  GetParticipantPositionService,
  GetPositionService,
} from './core/application/services/get-position.service';
import { AdjustLimitCommandHandler } from './interface/commands/adjust-limit.command';
import { JoinOpenCycleService } from './core/application/services/join-open-cycle.service';
import { JoinOpenCycleCommandHandler } from './interface/commands/join-open-cycle.handler';
import {
  GetParticipantPositionQueryHandler,
  GetPositionQueryHandler,
  ListPositionsQueryHandler,
} from './interface/queries/get-position.query';
import { PARTICIPANT_DIRECTORY, ParticipantDirectory } from '@app/participants';
import {
  CYCLE_GATE,
  CycleGate,
} from './core/application/ports/cycle-gate.port';
import {
  CYCLE_REPOSITORY,
  CycleRepository,
} from './core/application/ports/cycle-repository.port';
import { EnsureOpenCycleService } from './core/application/services/ensure-open-cycle.service';
import { ProvisionCycleService } from './core/application/services/provision-cycle.service';
import { SETTLEMENT_FILE_STORE } from './core/application/ports/settlement-file-store.port';
import { PostgresCycleGate } from './infrastructure/persistence/postgres-cycle-gate';
import { TypeOrmSettlementFileRepository } from './infrastructure/persistence/repositories/settlement-file.repository';
import {
  GetCycleQueryHandler,
  GetSettlementFileQueryHandler,
  ListCyclesQueryHandler,
} from './interface/queries/cycle.queries';
import { TypeOrmCycleRepository } from './infrastructure/persistence/repositories/cycle.repository';

export const cyclesProviders: Provider[] = [
  {
    provide: CYCLE_REPOSITORY,
    useFactory: (ds: DataSource) => new TypeOrmCycleRepository(ds),
    inject: [DATA_SOURCE],
  },
  {
    provide: CYCLE_GATE,
    useFactory: (ds: DataSource, runner: TransactionRunner) =>
      new PostgresCycleGate(ds, runner),
    inject: [DATA_SOURCE, TRANSACTION_RUNNER],
  },
  {
    provide: ProvisionCycleService,
    useFactory: (
      c: CycleRepository,
      p: ParticipantDirectory,
      l: LedgerPort,
      clock: Clock,
      cfg: AppConfig,
    ) => new ProvisionCycleService(c, p, l, clock, cfg.blnkLedgerName),
    inject: [
      CYCLE_REPOSITORY,
      PARTICIPANT_DIRECTORY,
      LEDGER,
      CLOCK,
      APP_CONFIG,
    ],
  },
  {
    provide: JoinOpenCycleService,
    useFactory: (
      c: CycleRepository,
      g: CycleGate,
      p: ParticipantDirectory,
      provision: ProvisionCycleService,
    ) => new JoinOpenCycleService(c, g, p, provision),
    inject: [
      CYCLE_REPOSITORY,
      CYCLE_GATE,
      PARTICIPANT_DIRECTORY,
      ProvisionCycleService,
    ],
  },
  JoinOpenCycleCommandHandler,
  {
    provide: EnsureOpenCycleService,
    useFactory: (c: CycleRepository, p: ProvisionCycleService, clock: Clock) =>
      new EnsureOpenCycleService(c, p, clock),
    inject: [CYCLE_REPOSITORY, ProvisionCycleService, CLOCK],
  },
  {
    provide: SETTLEMENT_FILE_STORE,
    useFactory: (ds: DataSource) => new TypeOrmSettlementFileRepository(ds),
    inject: [DATA_SOURCE],
  },
  ListCyclesQueryHandler,
  GetCycleQueryHandler,
  GetSettlementFileQueryHandler,
  {
    provide: AdjustLimitService,
    useFactory: (
      c: CycleRepository,
      g: CycleGate,
      l: LedgerPort,
      p: ParticipantDirectory,
      log: LoggerPort,
    ) => new AdjustLimitService(c, g, l, p, log),
    inject: [
      CYCLE_REPOSITORY,
      CYCLE_GATE,
      LEDGER,
      PARTICIPANT_DIRECTORY,
      LOGGER,
    ],
  },
  {
    provide: GetPositionService,
    useFactory: (c: CycleRepository, l: LedgerPort) =>
      new GetPositionService(c, l),
    inject: [CYCLE_REPOSITORY, LEDGER],
  },
  AdjustLimitCommandHandler,
  {
    provide: GetParticipantPositionService,
    useFactory: (p: ParticipantDirectory, positions: GetPositionService) =>
      new GetParticipantPositionService(p, positions),
    inject: [PARTICIPANT_DIRECTORY, GetPositionService],
  },
  GetPositionQueryHandler,
  ListPositionsQueryHandler,
  GetParticipantPositionQueryHandler,
];
