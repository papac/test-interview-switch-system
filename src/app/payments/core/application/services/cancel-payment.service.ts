import { assertCanCancel, AuditRecorder, Principal } from '@app/auth';
import type { CycleGate, CycleRepository } from '@app/cycles';
import type { Outbox } from '@app/notifications';
import { Clock, DomainError } from '@vendor/domain';
import { LedgerPort, LoggerPort } from '@vendor/domain/ports';
import { Payment } from '../../domain/entities/payment.entity';
import { PaymentRepository } from '../ports/payment-repository.port';
import { paymentEvent } from './payment-events';

/**
 * Annulation par l'émetteur, possible tant que le cycle du paiement est ouvert.
 * On passe l'écriture inverse `cancel:{id}` dans Blnk. L'annulation passe
 * toujours, même si elle met le récepteur au-delà de sa limite (voir ADR-002) ;
 * dans ce cas, on le note dans les logs.
 */
export class CancelPaymentService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly cycles: CycleRepository,
    private readonly gate: CycleGate,
    private readonly ledger: LedgerPort,
    private readonly outbox: Outbox,
    private readonly audit: AuditRecorder,
    private readonly clock: Clock,
    private readonly logger: LoggerPort,
  ) {}

  async execute(input: {
    principal: Principal;
    paymentId: string;
  }): Promise<Payment> {
    const found = await this.payments.findById(input.paymentId);
    if (!found) throw new DomainError('NOT_FOUND', 'payment not found');
    this.logger.bindContext({ payment_ref: found.reference });
    try {
      assertCanCancel(input.principal, found);
    } catch (e) {
      const actorId =
        input.principal.kind === 'participant'
          ? input.principal.participantCode
          : input.principal.userId;
      await this.audit.record({
        actorType: input.principal.kind,
        actorId,
        action: 'payments.cancel',
        resource: found.reference,
        outcome: 'DENIED',
        reason: (e as Error).message,
      });
      throw e;
    }
    if (found.status === 'CANCELLED') return found;

    let receiverBalanceId: string | undefined;
    const cancelled = await this.gate.withCycle(
      found.cycleId,
      ['OPEN'],
      async (cycle) => {
        const p = (await this.payments.findById(found.id, 'update'))!;
        if (p.status === 'CANCELLED') return p;
        if (p.status !== 'ACCEPTED')
          throw new DomainError(
            'INVALID_TRANSITION',
            `cannot cancel a ${p.status} payment`,
          );
        const sender = (await this.cycles.balanceOf(cycle.id, p.senderId))!;
        const receiver = (await this.cycles.balanceOf(
          cycle.id,
          p.receiverId!,
        ))!;
        const out = await this.ledger.transfer({
          reference: `cancel:${p.id}`,
          amount: p.amount,
          source: receiver.blnkBalanceId,
          destination: sender.blnkBalanceId,
          allowOverdraft: true,
          metadata: {
            kind: 'cancellation',
            paymentId: p.id,
            reference: p.reference,
            cycle: cycle.id,
          },
        });
        p.cancel(
          out.kind === 'APPLIED' ? out.ledgerTxnId : undefined,
          this.clock.now(),
        );
        await this.payments.save(p);
        await this.outbox.enqueue([
          paymentEvent('payment.cancelled', p, p.senderId),
          paymentEvent('payment.cancelled', p, p.receiverId!),
        ]);
        this.logger.info('payment.cancelled', { amount: p.amount.toString() });
        receiverBalanceId = receiver.blnkBalanceId;
        return p;
      },
    );
    // Simple contrôle pour les logs, hors transaction : s'il échoue, il ne doit
    // pas annuler l'écriture déjà faite dans Blnk.
    if (receiverBalanceId) {
      try {
        if ((await this.ledger.getBalance(receiverBalanceId)) < 0n) {
          this.logger.warn('limit.breached_by_cancellation', {
            participant: cancelled.receiverCode,
          });
        }
      } catch (e) {
        this.logger.warn('limit.breach_check_failed', {
          participant: cancelled.receiverCode,
          err: (e as Error).message,
        });
      }
    }
    return cancelled;
  }
}
