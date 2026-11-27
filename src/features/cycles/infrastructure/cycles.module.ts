import { Module } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { APP_CONFIG, AppConfig } from '../../../shared/infrastructure/config/config';
import { DATA_SOURCE } from '../../../shared/infrastructure/database/database.module';
import { Clock, CLOCK } from '../../../shared/kernel';
import { LEDGER, LedgerPort, TRANSACTION_RUNNER, TransactionRunner } from '../../../shared/ports';
import { PARTICIPANT_DIRECTORY, ParticipantDirectory, ParticipantsModule } from '../../participants';
import { CYCLE_GATE } from '../application/cycle-gate.port';
import { CYCLE_REPOSITORY, CycleRepository } from '../application/cycle-repository.port';
import { EnsureOpenCycleUseCase } from '../application/ensure-open-cycle.use-case';
import { ProvisionCycleUseCase } from '../application/provision-cycle.use-case';
import { PostgresCycleGate } from './postgres-cycle-gate';
import { TypeOrmCycleRepository } from './typeorm-cycle.repository';

@Module({
  imports: [ParticipantsModule],
  providers: [
    { provide: CYCLE_REPOSITORY, useFactory: (ds: DataSource) => new TypeOrmCycleRepository(ds), inject: [DATA_SOURCE] },
    {
      provide: CYCLE_GATE,
      useFactory: (ds: DataSource, runner: TransactionRunner) => new PostgresCycleGate(ds, runner),
      inject: [DATA_SOURCE, TRANSACTION_RUNNER],
    },
    {
      provide: ProvisionCycleUseCase,
      useFactory: (c: CycleRepository, p: ParticipantDirectory, l: LedgerPort, clock: Clock, cfg: AppConfig) =>
        new ProvisionCycleUseCase(c, p, l, clock, cfg.blnkLedgerName),
      inject: [CYCLE_REPOSITORY, PARTICIPANT_DIRECTORY, LEDGER, CLOCK, APP_CONFIG],
    },
    {
      provide: EnsureOpenCycleUseCase,
      useFactory: (c: CycleRepository, p: ProvisionCycleUseCase, clock: Clock) => new EnsureOpenCycleUseCase(c, p, clock),
      inject: [CYCLE_REPOSITORY, ProvisionCycleUseCase, CLOCK],
    },
  ],
  exports: [CYCLE_REPOSITORY, CYCLE_GATE, ProvisionCycleUseCase, EnsureOpenCycleUseCase],
})
export class CyclesModule {}
