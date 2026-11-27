import { DomainError } from '@vendor/domain';

export type NettablePayment = {
  senderId: string;
  receiverId: string;
  amount: bigint;
};

/**
 * Compensation multilatérale : position nette = reçus − envoyés, par participant.
 * `participants` force la présence (à zéro) de ceux qui n'ont aucun paiement.
 */
export function computeNetPositions(
  payments: NettablePayment[],
  participants: string[] = [],
): Map<string, bigint> {
  const positions = new Map<string, bigint>(participants.map((p) => [p, 0n]));
  for (const p of payments) {
    positions.set(p.senderId, (positions.get(p.senderId) ?? 0n) - p.amount);
    positions.set(p.receiverId, (positions.get(p.receiverId) ?? 0n) + p.amount);
  }
  return positions;
}

/** Invariant d'une chambre de compensation fermée : la somme des positions nettes est nulle. */
export function assertZeroSum(positions: Map<string, bigint>): void {
  let sum = 0n;
  for (const v of positions.values()) sum += v;
  if (sum !== 0n)
    throw new DomainError('INVALID_TRANSITION', `zero-sum violated: ${sum}`);
}
