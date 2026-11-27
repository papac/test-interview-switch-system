export type EventType =
  | 'payment.accepted'
  | 'payment.rejected'
  | 'payment.failed'
  | 'payment.cancelled'
  | 'cycle.closed'
  | 'settlement.position'
  | 'cycle.settled';

export type NewEvent = {
  participantId: string;
  type: EventType;
  payload: Record<string, unknown>;
  paymentRef?: string;
};

/** Contenu envoyé au participant par webhook, et renvoyé par GET /v1/events. */
export type EventEnvelope = {
  id: string;
  seq: number;
  type: EventType;
  occurredAt: string;
  data: Record<string, unknown>;
};
