/** Boîte de réception des webhooks d'un participant simulé : déduplication par identifiant d'événement. */
export class WebhookInbox {
  private readonly byParticipant = new Map<string, Map<string, unknown>>();

  /** Renvoie vrai si l'événement est nouveau, faux si c'est une redélivrance (au moins une fois). */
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
