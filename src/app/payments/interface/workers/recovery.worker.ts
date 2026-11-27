import { Inject, Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { RecoverPendingPaymentsService } from '../../core/application/services/recover-pending-payments.service';

/**
 * Processus switch-cycles : toutes les 5 s, termine les paiements restés
 * RECEIVED.
 */
@Injectable()
export class RecoveryWorker {
  private readonly logger = new Logger('recovery');
  private busy = false;

  constructor(
    @Inject(RecoverPendingPaymentsService)
    private readonly recover: RecoverPendingPaymentsService,
  ) {}

  @Interval('payments-recovery', 5_000)
  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.recover.execute();
    } catch (e) {
      this.logger.error(
        { err: (e as Error).message },
        'payment.recovery_tick_failed',
      );
    } finally {
      this.busy = false;
    }
  }
}
