/**
 * Boîte de réception des webhooks d'un participant simulé. Elle ignore les
 * événements déjà reçus (même identifiant).
 */
export class WebhookInbox {
  private readonly byParticipant = new Map<string, Map<string, unknown>>();

  /**
   * Vrai si l'événement est nouveau, faux s'il a déjà été reçu (envoi en
   * double).
   */
  receive(participant: string, eventId: string, event: unknown): boolean {
    let events = this.byParticipant.get(participant);
    if (!events) {
      events = new Map();
      this.byParticipant.set(participant, events);
    }
    if (events.has(eventId)) return false;
    events.set(eventId, event);
    return true;
  }

  eventIds(participant: string): string[] {
    return [...(this.byParticipant.get(participant)?.keys() ?? [])];
  }

  events(participant: string): unknown[] {
    return [...(this.byParticipant.get(participant)?.values() ?? [])];
  }

  clear(): void {
    this.byParticipant.clear();
  }
}
