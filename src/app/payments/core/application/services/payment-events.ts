import type { EventType, NewEvent } from '@app/notifications';
import { Payment } from '../../domain/entities/payment.entity';

/**
 * Données envoyées aux participants : aucune donnée personnelle (payer et payee
 * restent dans le switch).
 */
export function paymentEvent(
  type: EventType,
  p: Payment,
  participantId: string,
): NewEvent {
  return {
    participantId,
    type,
    paymentRef: p.reference,
    payload: {
      paymentId: p.id,
      reference: p.reference,
      status: p.status,
      sender: p.senderCode,
      receiver: p.receiverCode,
      amount: p.amount.toString(),
      currency: p.currency,
      paymentType: p.type,
      cycleId: p.cycleId,
      ...(p.rejectionReason ? { reason: p.rejectionReason } : {}),
    },
  };
}
