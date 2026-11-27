import { EventEnvelope } from '../../domain/entities/outbox-event';

/**
 * Un participant peut relire tous ses événements après un numéro de séquence
 * donné.
 */
export interface EventFeed {
  listForParticipant(
    participantId: string,
    afterSeq: number,
    limit: number,
  ): Promise<EventEnvelope[]>;
  replay(eventId: string): Promise<boolean>;
}

export const EVENT_FEED = Symbol('EVENT_FEED');
