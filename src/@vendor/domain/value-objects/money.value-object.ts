import { DomainError } from '@vendor/domain/exception/domain.error';

/** Devise unique de la compensation. Le XOF n'a pas de centimes. */
export type Currency = 'XOF';
export const SETTLEMENT_CURRENCY: Currency = 'XOF';

/** Montant maximum d'un paiement. */
export const MAX_PAYMENT_AMOUNT = 5_000_000n;

/**
 * Convertit le montant reçu en JSON en bigint. Refuse tout ce qui n'est pas un
 * entier positif, sûr en JavaScript et sous le plafond.
 */
export function parseAmount(raw: unknown): bigint {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw)) {
    throw new DomainError('VALIDATION_FAILED', 'amount must be an integer', {
      field: 'amount',
    });
  }
  const amount = BigInt(raw);
  if (amount <= 0n) {
    throw new DomainError('VALIDATION_FAILED', 'amount must be positive', {
      field: 'amount',
    });
  }
  if (amount > MAX_PAYMENT_AMOUNT) {
    throw new DomainError(
      'VALIDATION_FAILED',
      `amount exceeds ${MAX_PAYMENT_AMOUNT}`,
      { field: 'amount' },
    );
  }
  return amount;
}
