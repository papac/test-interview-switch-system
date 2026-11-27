export type AuditEntry = {
  actorType: 'participant' | 'operator' | 'system';
  actorId: string;
  action: string;
  resource?: string;
  outcome: 'ALLOWED' | 'DENIED';
  reason?: string;
};

/**
 * Journal d'audit, où l'on ne fait qu'ajouter : refus d'accès et actions des
 * opérateurs.
 */
export interface AuditRecorder {
  record(entry: AuditEntry): Promise<void>;
}

export const AUDIT_RECORDER = Symbol('AUDIT_RECORDER');
