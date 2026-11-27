import { assertCanView, AuditRecorder, Principal } from '@app/auth';
import { DomainError } from '@vendor/domain';
import { Payment } from '../../domain/entities/payment.entity';
import {
  PaymentFilter,
  PaymentRepository,
} from '../ports/payment-repository.port';

/**
 * Un participant ne peut consulter un paiement que s'il en est l'émetteur ou le
 * récepteur. Tout autre accès est refusé et noté dans l'audit.
 */
export class GetPaymentService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly audit: AuditRecorder,
  ) {}

  async execute(input: {
    principal: Principal;
    paymentId: string;
  }): Promise<Payment> {
    const p = await this.payments.findById(input.paymentId);
    if (!p) throw new DomainError('NOT_FOUND', 'payment not found');
    try {
      assertCanView(input.principal, p);
    } catch (e) {
      const actorId =
        input.principal.kind === 'participant'
          ? input.principal.participantCode
          : input.principal.userId;
      await this.audit.record({
        actorType: input.principal.kind,
        actorId,
        action: 'payments.read',
        resource: p.reference,
        outcome: 'DENIED',
        reason: (e as Error).message,
      });
      throw e;
    }
    return p;
  }

  list(filter: PaymentFilter): Promise<Payment[]> {
    return this.payments.list({
      ...filter,
      limit: Math.min(Math.max(filter.limit, 1), 500),
    });
  }

  async byReference(reference: string): Promise<Payment> {
    const p = await this.payments.findByReference(reference);
    if (!p)
      throw new DomainError('NOT_FOUND', `payment ${reference} not found`);
    return p;
  }
}
