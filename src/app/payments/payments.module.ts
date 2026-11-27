import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { CyclesModule } from '@app/cycles';
import { NotificationsModule } from '@app/notifications';
import { ParticipantsModule } from '@app/participants';
import { PAYMENT_REPOSITORY } from './core/application/ports/payment-repository.port';
import { RecoverPendingPaymentsService } from './core/application/services/recover-pending-payments.service';
import { ResolvePendingPaymentService } from './core/application/services/resolve-pending-payment.service';
import { paymentsProviders } from './payments.provider';

@Module({
  imports: [
    CqrsModule,
    ParticipantsModule,
    CyclesModule,
    NotificationsModule.forRoot({ worker: false }),
  ],
  providers: paymentsProviders,
  exports: [
    PAYMENT_REPOSITORY,
    ResolvePendingPaymentService,
    RecoverPendingPaymentsService,
  ],
})
export class PaymentsModule {}
