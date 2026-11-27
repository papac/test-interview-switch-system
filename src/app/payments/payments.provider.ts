import { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AUDIT_RECORDER, AuditRecorder } from '@app/auth';
import {
  CYCLE_GATE,
  CYCLE_REPOSITORY,
  CycleGate,
  CycleRepository,
} from '@app/cycles';
import { Outbox, OUTBOX } from '@app/notifications';
import { PARTICIPANT_DIRECTORY, ParticipantDirectory } from '@app/participants';
import { Clock, CLOCK } from '@vendor/domain';
import {
  FEATURE_FLAGS,
  FeatureFlags,
  LEDGER,
  LedgerPort,
  LOGGER,
  LoggerPort,
  TRANSACTION_RUNNER,
  TransactionRunner,
} from '@vendor/domain/ports';
import { DATA_SOURCE } from '@vendor/infrastructure/database/database.module';
import {
  PAYMENT_REPOSITORY,
  PaymentRepository,
} from './core/application/ports/payment-repository.port';
import {
  POSITION_LOCK,
  PositionLock,
} from './core/application/ports/position-lock.port';
import { PostgresPositionLock } from './infrastructure/persistence/postgres-position-lock';
import { CancelPaymentService } from './core/application/services/cancel-payment.service';
import { GetPaymentService } from './core/application/services/get-payment.service';
import { InitiatePaymentService } from './core/application/services/initiate-payment.service';
import { RecoverPendingPaymentsService } from './core/application/services/recover-pending-payments.service';
import { ResolvePendingPaymentService } from './core/application/services/resolve-pending-payment.service';
import { TypeOrmPaymentRepository } from './infrastructure/persistence/repositories/payment.repository';
import { CancelPaymentCommandHandler } from './interface/commands/cancel-payment.command';
import { InitiatePaymentCommandHandler } from './interface/commands/initiate-payment.command';
import {
  FindPaymentByReferenceQueryHandler,
  GetPaymentQueryHandler,
  ListPaymentsQueryHandler,
} from './interface/queries/payment.queries';

export const paymentsProviders: Provider[] = [
  {
    provide: PAYMENT_REPOSITORY,
    useFactory: (ds: DataSource) => new TypeOrmPaymentRepository(ds),
    inject: [DATA_SOURCE],
  },
  {
    provide: POSITION_LOCK,
    useFactory: (ds: DataSource) => new PostgresPositionLock(ds),
    inject: [DATA_SOURCE],
  },
  {
    provide: ResolvePendingPaymentService,
    useFactory: (
      r: PaymentRepository,
      c: CycleRepository,
      g: CycleGate,
      l: LedgerPort,
      o: Outbox,
      p: ParticipantDirectory,
      clock: Clock,
      log: LoggerPort,
      lock: PositionLock,
    ) => new ResolvePendingPaymentService(r, c, g, l, o, p, clock, log, lock),
    inject: [
      PAYMENT_REPOSITORY,
      CYCLE_REPOSITORY,
      CYCLE_GATE,
      LEDGER,
      OUTBOX,
      PARTICIPANT_DIRECTORY,
      CLOCK,
      LOGGER,
      POSITION_LOCK,
    ],
  },
  {
    provide: InitiatePaymentService,
    useFactory: (
      r: PaymentRepository,
      p: ParticipantDirectory,
      g: CycleGate,
      o: Outbox,
      f: FeatureFlags,
      res: ResolvePendingPaymentService,
      t: TransactionRunner,
      clock: Clock,
      log: LoggerPort,
    ) => new InitiatePaymentService(r, p, g, o, f, res, t, clock, log),
    inject: [
      PAYMENT_REPOSITORY,
      PARTICIPANT_DIRECTORY,
      CYCLE_GATE,
      OUTBOX,
      FEATURE_FLAGS,
      ResolvePendingPaymentService,
      TRANSACTION_RUNNER,
      CLOCK,
      LOGGER,
    ],
  },
  {
    provide: CancelPaymentService,
    useFactory: (
      r: PaymentRepository,
      c: CycleRepository,
      g: CycleGate,
      l: LedgerPort,
      o: Outbox,
      a: AuditRecorder,
      clock: Clock,
      log: LoggerPort,
    ) => new CancelPaymentService(r, c, g, l, o, a, clock, log),
    inject: [
      PAYMENT_REPOSITORY,
      CYCLE_REPOSITORY,
      CYCLE_GATE,
      LEDGER,
      OUTBOX,
      AUDIT_RECORDER,
      CLOCK,
      LOGGER,
    ],
  },
  {
    provide: GetPaymentService,
    useFactory: (r: PaymentRepository, a: AuditRecorder) =>
      new GetPaymentService(r, a),
    inject: [PAYMENT_REPOSITORY, AUDIT_RECORDER],
  },
  {
    provide: RecoverPendingPaymentsService,
    useFactory: (
      r: PaymentRepository,
      res: ResolvePendingPaymentService,
      clock: Clock,
      log: LoggerPort,
    ) => new RecoverPendingPaymentsService(r, res, clock, log),
    inject: [PAYMENT_REPOSITORY, ResolvePendingPaymentService, CLOCK, LOGGER],
  },
  InitiatePaymentCommandHandler,
  CancelPaymentCommandHandler,
  GetPaymentQueryHandler,
  ListPaymentsQueryHandler,
  FindPaymentByReferenceQueryHandler,
];
