import { v7 as uuidv7 } from 'uuid';

/**
 * Identifiant qui suit l'ordre de création (UUIDv7) : efficace pour les index
 * et pratique pour trier.
 */
export function newId(): string {
  return uuidv7();
}

/**
 * Référence lisible d'un paiement, pour le support et les logs :
 * PAY-YYYYMMDD-000123.
 */
export function paymentReference(seq: number, at: Date): string {
  const day = at.toISOString().slice(0, 10).replaceAll('-', '');
  return `PAY-${day}-${String(seq).padStart(6, '0')}`;
}
