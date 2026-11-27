import { DomainError } from '@vendor/domain/exception/domain.error';

/** Devise unique de compensation (design §2). Le XOF n'a pas d'unité mineure. */
export type Currency = 'XOF';
export const SETTLEMENT_CURRENCY: Currency = 'XOF';

/** Plafond unitaire d'un paiement (design §16). */
export const MAX_PAYMENT_AMOUNT = 5_000_000n;

/**
 * Convertit un montant reçu en JSON en bigint.
 * Refuse tout ce qui n'est pas un entier JS sûr, strictement positif et sous le plafond.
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
