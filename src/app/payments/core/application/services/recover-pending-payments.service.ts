import { Clock } from '@vendor/domain';
import { LoggerPort } from '@vendor/domain/ports';
import { PaymentRepository } from '../ports/payment-repository.port';
import { ResolvePendingPaymentService } from './resolve-pending-payment.service';

const STALE_AFTER_MS = 10_000;

/**
 * Récupération des paiements restés RECEIVED (Blnk indisponible, processus tué entre Blnk et le commit) :
 * re-post avec la même référence sous le verrou du cycle ouvert (design §8.4). Les paiements d'un cycle
 * en clôture sont résolus par la clôture elle-même (étape ORPHANS_RESOLVED).
 */
export class RecoverPendingPaymentsService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly resolve: ResolvePendingPaymentService,
    private readonly clock: Clock,
    private readonly logger: LoggerPort,
  ) {}

  async execute(): Promise<{
    resolved: number;
    stillPending: number;
    errors: number;
  }> {
    const stale = await this.payments.findStaleReceived(
      new Date(this.clock.now().getTime() - STALE_AFTER_MS),
    );
    const result = { resolved: 0, stillPending: 0, errors: 0 };
    for (const p of stale) {
      try {
        const out = await this.resolve.execute(p.id, ['OPEN']);
        if (out.status === 'RECEIVED') result.stillPending++;
        else result.resolved++;
      } catch (e) {
        result.errors++;
        this.logger.warn('payment.recovery_failed', {
          payment_ref: p.reference,
          err: (e as Error).message,
        });
      }
    }
    if (stale.length) this.logger.info('payment.recovery_batch', result);
    return result;
  }
}
