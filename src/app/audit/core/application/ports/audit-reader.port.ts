export type AuditRecord = {
  id: string;
  at: Date;
  actorType: string;
  actorId: string;
  action: string;
  resource: string | null;
  outcome: 'ALLOWED' | 'DENIED';
  reason: string | null;
  traceId: string | null;
};

export type AuditFilter = {
  outcome?: 'ALLOWED' | 'DENIED';
  actorId?: string;
  limit: number;
};

export interface AuditReader {
  list(filter: AuditFilter): Promise<AuditRecord[]>;
}

export const AUDIT_READER = Symbol('AUDIT_READER');
