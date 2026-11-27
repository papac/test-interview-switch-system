import { computeNetPositions, PaymentsOfCycle } from '@app/cycles';
import { PaymentRepository } from '../../core/application/ports/payment-repository.port';
import { ResolvePendingPaymentService } from '../../core/application/services/resolve-pending-payment.service';

/** Implémente le port de clôture de cycles à partir des paiements (câblé par la racine de composition). */
export class PaymentsOfCycleAdapter implements PaymentsOfCycle {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly resolve: ResolvePendingPaymentService,
    private readonly clock: { now(): Date } = { now: () => new Date() },
  ) {}

  async resolvePending(cycleId: string): Promise<number> {
    let remaining = 0;
    for (const p of await this.payments.listByCycle(cycleId, ['RECEIVED'])) {
      const out = await this.resolve.execute(p.id, ['OPEN', 'CLOSING']);
      if (out.status === 'RECEIVED') remaining++;
    }
    return remaining;
  }

  async netPositions(cycleId: string): Promise<Map<string, bigint>> {
    const accepted = await this.payments.listByCycle(cycleId, [
      'ACCEPTED',
      'CLEARED',
      'SETTLED',
    ]);
    return computeNetPositions(
      accepted.map((p) => ({
        senderId: p.senderId,
        receiverId: p.receiverId!,
        amount: p.amount,
      })),
    );
  }

  markCleared(cycleId: string): Promise<number> {
    return this.payments.markCycle(
      cycleId,
      'ACCEPTED',
      'CLEARED',
      this.clock.now(),
    );
  }

  markSettled(cycleId: string): Promise<number> {
    return this.payments.markCycle(
      cycleId,
      'CLEARED',
      'SETTLED',
      this.clock.now(),
    );
  }
}
