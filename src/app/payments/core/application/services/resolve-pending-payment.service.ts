import type { CycleGate, CycleRepository, CycleStatus } from '@app/cycles';
import type { Outbox } from '@app/notifications';
import { Clock, DomainError } from '@vendor/domain';
import {
  LedgerPort,
  LedgerUnavailableError,
  LoggerPort,
} from '@vendor/domain/ports';
import type { ParticipantDirectory } from '@app/participants';
import { Payment } from '../../domain/entities/payment.entity';
import { PaymentRepository } from '../ports/payment-repository.port';
import { NO_POSITION_LOCK, PositionLock } from '../ports/position-lock.port';
import { paymentEvent } from './payment-events';

/**
 * Écrit un paiement RECEIVED dans Blnk sous le verrou partagé de son cycle (design §8.1, Tx2).
 * Blnk décide : appliqué (ou doublon = déjà appliqué) → ACCEPTED ; fonds insuffisants → REJECTED.
 * Blnk indisponible ou cycle plus dans un statut autorisé → rollback, le paiement reste RECEIVED.
 * Rejouable : la référence `pay:{id}` empêche toute double écriture (récupération, design §8.4).
 */
export class ResolvePendingPaymentService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly cycles: CycleRepository,
    private readonly gate: CycleGate,
    private readonly ledger: LedgerPort,
    private readonly outbox: Outbox,
    private readonly participants: ParticipantDirectory,
    private readonly clock: Clock,
    private readonly logger: LoggerPort,
    private readonly positionLock: PositionLock = NO_POSITION_LOCK,
  ) {}

  async execute(paymentId: string, allowed: CycleStatus[]): Promise<Payment> {
    const current = await this.payments.findById(paymentId);
    if (!current)
      throw new DomainError('NOT_FOUND', `payment ${paymentId} not found`);
    if (current.status !== 'RECEIVED') return current;
    this.logger.bindContext({ payment_ref: current.reference });
    try {
      return await this.gate.withCycle(
        current.cycleId,
        allowed,
        async (cycle) => {
          const p = (await this.payments.findById(paymentId, 'update'))!;
          if (p.status !== 'RECEIVED') return p;
          const now = this.clock.now();
          const source = await this.cycles.balanceOf(cycle.id, p.senderId);
          const destination = p.receiverId
            ? await this.cycles.balanceOf(cycle.id, p.receiverId)
            : null;
          if (!source || !destination) {
            p.reject('NOT_PROVISIONED_IN_CYCLE', now);
            await this.payments.save(p);
            await this.outbox.enqueue([
              paymentEvent('payment.rejected', p, p.senderId),
            ]);
            return p;
          }
          const out = await this.positionLock.withLock(
            [p.senderId, p.receiverId!],
            () =>
              this.ledger.transfer({
                reference: `pay:${p.id}`,
                amount: p.amount,
                source: source.blnkBalanceId,
                destination: destination.blnkBalanceId,
                allowOverdraft: false,
                metadata: {
                  kind: 'payment',
                  paymentId: p.id,
                  reference: p.reference,
                  cycle: cycle.id,
                },
              }),
          );
          if (out.kind === 'INSUFFICIENT_FUNDS') {
            p.reject('EXPOSURE_LIMIT_EXCEEDED', now);
            await this.payments.save(p);
            await this.outbox.enqueue([
              paymentEvent('payment.rejected', p, p.senderId),
            ]);
            this.logger.info('payment.rejected', {
              reason: 'EXPOSURE_LIMIT_EXCEEDED',
              amount: p.amount.toString(),
            });
            return p;
          }
          p.accept(out.kind === 'APPLIED' ? out.ledgerTxnId : undefined, now);
          await this.payments.save(p);
          await this.outbox.enqueue([
            paymentEvent('payment.accepted', p, p.senderId),
            paymentEvent('payment.accepted', p, p.receiverId!),
          ]);
          this.logger.info('payment.accepted', {
            amount: p.amount.toString(),
            ledger_outcome: out.kind,
          });
          return p;
        },
      );
    } catch (e) {
      if (
        e instanceof LedgerUnavailableError ||
        (e instanceof DomainError && e.code === 'CYCLE_CLOSED')
      ) {
        this.logger.warn('payment.pending', {
          reason:
            e instanceof LedgerUnavailableError
              ? 'ledger_unavailable'
              : 'cycle_not_open',
        });
        return (await this.payments.findById(paymentId))!;
      }
      throw e;
    }
  }
}
