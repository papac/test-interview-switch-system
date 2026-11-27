import { maskPii } from '@vendor/infrastructure/adapters/logger/redaction';
import {
  PartyDetails,
  Payment,
} from '../../core/domain/entities/payment.entity';

const mask = (p?: PartyDetails) =>
  p
    ? Object.fromEntries(
        Object.entries(p).map(([k, v]) => [
          k,
          typeof v === 'string' ? maskPii(v) : v,
        ]),
      )
    : undefined;

/**
 * Paiement tel que renvoyé par l'API : montants en texte, données personnelles
 * masquées.
 */
export function toPaymentView(p: Payment) {
  const props = p.toProps();
  return {
    id: props.id,
    reference: props.reference,
    status: props.status,
    sender: props.senderCode,
    receiver: props.receiverCode,
    amount: props.amount.toString(),
    currency: props.currency,
    type: props.type,
    cycleId: props.cycleId,
    externalRef: props.externalRef,
    rejectionReason: props.rejectionReason,
    payer: mask(props.payer),
    payee: mask(props.payee),
    createdAt: props.createdAt.toISOString(),
    updatedAt: props.updatedAt.toISOString(),
  };
}

export type PaymentView = ReturnType<typeof toPaymentView>;
