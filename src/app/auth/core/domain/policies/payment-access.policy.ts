import { DomainError } from '@vendor/domain';
import { Principal } from '../entities/principal';

type Owned = { senderId: string; receiverId: string | null };

/**
 * Un participant ne voit que les paiements dont il est l'émetteur ou le
 * récepteur.
 */
export function assertCanView(principal: Principal, payment: Owned): void {
  if (principal.kind !== 'participant')
    throw new DomainError('FORBIDDEN', 'participant route');
  if (
    principal.participantId !== payment.senderId &&
    principal.participantId !== payment.receiverId
  ) {
    throw new DomainError('FORBIDDEN', 'not a party to this payment');
  }
}

/** Seul l'émetteur peut annuler. */
export function assertCanCancel(principal: Principal, payment: Owned): void {
  if (principal.kind !== 'participant')
    throw new DomainError('FORBIDDEN', 'participant route');
  if (principal.participantId !== payment.senderId)
    throw new DomainError('FORBIDDEN', 'only the sender can cancel');
}
