export type AuditEntry = {
  actorType: 'participant' | 'operator' | 'system';
  actorId: string;
  action: string;
  resource?: string;
  outcome: 'ALLOWED' | 'DENIED';
  reason?: string;
};

/** Journal d'audit en ajout seul : refus d'accès et actions opérateur (design §9). */
export interface AuditRecorder {
  record(entry: AuditEntry): Promise<void>;
}

export const AUDIT_RECORDER = Symbol('AUDIT_RECORDER');
