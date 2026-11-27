import { z } from 'zod';
import { DomainError, parseAmount } from '@vendor/domain';
import {
  PartyDetails,
  PaymentType,
} from '../../core/domain/entities/payment.entity';

const party = z
  .object({
    name: z.string().max(140).optional(),
    phone: z.string().max(32).optional(),
    account: z.string().max(64).optional(),
  })
  .strict();

const schema = z
  .object({
    receiver: z.string().min(1).max(64),
    amount: z.unknown(),
    currency: z.literal('XOF'),
    type: z.enum(['TRANSFER', 'MERCHANT']),
    externalRef: z.string().max(64).optional(),
    payer: party.optional(),
    payee: party.optional(),
  })
  .strict();

export type InitiatePaymentDto = {
  receiver: string;
  amount: bigint;
  type: PaymentType;
  externalRef?: string;
  payer?: PartyDetails;
  payee?: PartyDetails;
};

/**
 * Vérifie le corps d'une demande de paiement. En cas d'erreur : 400
 * VALIDATION_FAILED.
 */
export function parseInitiatePayment(body: unknown): InitiatePaymentDto {
  const r = schema.safeParse(body);
  if (!r.success) {
    throw new DomainError(
      'VALIDATION_FAILED',
      r.error.issues
        .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
        .join('; '),
    );
  }
  const { receiver, amount, type, externalRef, payer, payee } = r.data;
  return {
    receiver,
    amount: parseAmount(amount),
    type,
    externalRef,
    payer,
    payee,
  };
}
