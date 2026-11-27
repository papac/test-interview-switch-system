import { NewEvent } from '../../domain/entities/outbox-event';

/**
 * Enregistre des événements dans la même transaction que la transition d'état qui les produit
 * (outbox transactionnelle) : ni transition sans événement, ni événement sans transition.
 */
export interface Outbox {
  enqueue(events: NewEvent[]): Promise<void>;
}

export const OUTBOX = Symbol('OUTBOX');
