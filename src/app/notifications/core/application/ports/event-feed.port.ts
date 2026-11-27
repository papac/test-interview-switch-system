import { EventEnvelope } from '../../domain/entities/outbox-event';

/** Rattrapage : un participant relit tout événement qui le concerne après un numéro de séquence. */
export interface EventFeed {
  listForParticipant(
    participantId: string,
    afterSeq: number,
    limit: number,
  ): Promise<EventEnvelope[]>;
  replay(eventId: string): Promise<boolean>;
}

export const EVENT_FEED = Symbol('EVENT_FEED');
