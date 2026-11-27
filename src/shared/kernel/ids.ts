import { v7 as uuidv7 } from 'uuid';

/** Identifiant ordonné dans le temps (UUIDv7) : bon pour les index B-tree et le tri chronologique. */
export function newId(): string {
  return uuidv7();
}

/** Référence lisible d'un paiement, utilisée par les opérations et dans les logs : PAY-YYYYMMDD-000123. */
export function paymentReference(seq: number, at: Date): string {
  const day = at.toISOString().slice(0, 10).replaceAll('-', '');
  return `PAY-${day}-${String(seq).padStart(6, '0')}`;
}
