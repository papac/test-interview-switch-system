import { DynamicModule, Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import {
  CloseCycleCommandHandler, CloseCycleService, CloseScheduler, CYCLE_GATE, CYCLE_REPOSITORY, CycleGate, CycleRepository, CyclesModule,
  PAYMENTS_OF_CYCLE, PaymentsOfCycle, ProvisionCycleService, SETTLEMENT_FILE_STORE, SettleCycleCommandHandler, SettleCycleService, SettlementFileStore,
} from '@app/cycles';
import { NotificationsModule, Outbox, OUTBOX } from '@app/notifications';
import { PAYMENT_REPOSITORY, PaymentRepository, PaymentsModule, PaymentsOfCycleAdapter, ResolvePendingPaymentService } from '@app/payments';
import { Clock, CLOCK } from '@vendor/domain';
import { FEATURE_FLAGS, FeatureFlags, LEDGER, LedgerPort, LOGGER, LoggerPort, TRANSACTION_RUNNER, TransactionRunner } from '@vendor/domain/ports';
import { APP_CONFIG, AppConfig } from '@vendor/infrastructure/config/config';

/**
 * Racine de composition de la compensation : relie cycles (clôture, règlement) et payments (paiements d'un cycle)
 * sans que l'une des fonctionnalités dépende de l'autre dans ce sens (ADR-001).
 */
@Module({})
export class ClearingModule {
  static forRoot(opts: { scheduler: boolean }): DynamicModule {
    return {
      module: ClearingModule,
      imports: [CqrsModule, CyclesModule, PaymentsModule, NotificationsModule.forRoot({ worker: false })],
      providers: [
        {
          provide: PAYMENTS_OF_CYCLE,
          useFactory: (r: PaymentRepository, res: ResolvePendingPaymentService, clock: Clock) => new PaymentsOfCycleAdapter(r, res, clock),
          inject: [PAYMENT_REPOSITORY, ResolvePendingPaymentService, CLOCK],
        },
        {
          provide: CloseCycleService,
          useFactory: (c: CycleRepository, g: CycleGate, p: ProvisionCycleService, l: LedgerPort, pc: PaymentsOfCycle, o: Outbox, f: FeatureFlags,
            files: SettlementFileStore, t: TransactionRunner, clock: Clock, log: LoggerPort, cfg: AppConfig) =>
            new CloseCycleService(c, g, p, l, pc, o, f, files, t, clock, log, cfg.usdcXofRate),
          inject: [CYCLE_REPOSITORY, CYCLE_GATE, ProvisionCycleService, LEDGER, PAYMENTS_OF_CYCLE, OUTBOX, FEATURE_FLAGS, SETTLEMENT_FILE_STORE, TRANSACTION_RUNNER, CLOCK, LOGGER, APP_CONFIG],
        },
        {
          provide: SettleCycleService,
          useFactory: (c: CycleRepository, l: LedgerPort, pc: PaymentsOfCycle, o: Outbox, t: TransactionRunner, clock: Clock, log: LoggerPort) =>
            new SettleCycleService(c, l, pc, o, t, clock, log),
          inject: [CYCLE_REPOSITORY, LEDGER, PAYMENTS_OF_CYCLE, OUTBOX, TRANSACTION_RUNNER, CLOCK, LOGGER],
        },
        CloseCycleCommandHandler,
        SettleCycleCommandHandler,
        ...(opts.scheduler ? [CloseScheduler] : []),
      ],
    };
  }
}
