/**
 * Codes d'erreur stables, renvoyés aux participants et utilisés dans le
 * domaine.
 */
export type ErrorCode =
  | 'EXPOSURE_LIMIT_EXCEEDED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'ALREADY_EXISTS'
  | 'INVALID_SIGNATURE'
  | 'REQUEST_EXPIRED'
  | 'CYCLE_CLOSED'
  | 'FEATURE_DISABLED'
  | 'FORBIDDEN'
  | 'INVALID_RECEIVER'
  | 'RECEIVER_UNAVAILABLE'
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'AUTH_UNAVAILABLE'
  | 'LEDGER_UNAVAILABLE'
  | 'INVALID_TRANSITION'
  | 'NOT_FOUND';

export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message ?? code);
    this.name = 'DomainError';
  }
}
