import { NewEvent } from '../../domain/entities/outbox-event';

/**
 * Enregistre les événements dans la même transaction que le changement d'état
 * qui les crée (outbox) : pas de changement sans événement, pas d'événement
 * sans changement.
 */
export interface Outbox {
  enqueue(events: NewEvent[]): Promise<void>;
}

export const OUTBOX = Symbol('OUTBOX');
