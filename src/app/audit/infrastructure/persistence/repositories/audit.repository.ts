import { DataSource } from 'typeorm';
import { currentContext } from '@vendor/infrastructure/adapters/logger/context';
import type { AuditEntry, AuditRecorder } from '@app/auth';
import {
  AuditFilter,
  AuditReader,
  AuditRecord,
} from '../../../core/application/ports/audit-reader.port';

/**
 * Écrit directement avec une connexion du pool, en dehors de la transaction en
 * cours : un refus doit rester noté même si la requête qui l'a causé échoue ou
 * est annulée. Le rôle de l'application peut seulement ajouter et lire dans
 * audit_log (voir la migration initiale).
 */
export class TypeOrmAuditRepository implements AuditRecorder, AuditReader {
  constructor(private readonly ds: DataSource) {}

  async record(e: AuditEntry): Promise<void> {
    await this.ds.query(
      `INSERT INTO audit_log (actor_type, actor_id, action, resource, outcome, reason, trace_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        e.actorType,
        e.actorId,
        e.action,
        e.resource ?? null,
        e.outcome,
        e.reason ?? null,
        currentContext().trace_id ?? null,
      ],
    );
  }

  async list(f: AuditFilter): Promise<AuditRecord[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (f.outcome) where.push(`outcome = $${params.push(f.outcome)}`);
    if (f.actorId) where.push(`actor_id = $${params.push(f.actorId)}`);
    params.push(f.limit);
    const rows = await this.ds.query(
      `SELECT * FROM audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT $${params.length}`,
      params,
    );
    return rows.map((r: any) => ({
      id: String(r.id),
      at: r.at,
      actorType: r.actor_type,
      actorId: r.actor_id,
      action: r.action,
      resource: r.resource,
      outcome: r.outcome,
      reason: r.reason,
      traceId: r.trace_id,
    }));
  }
}
