import { AuditFilter, AuditReader, AuditRecord } from './audit-reader.port';

export class ListAuditUseCase {
  constructor(private readonly reader: AuditReader) {}

  execute(filter: Partial<AuditFilter>): Promise<AuditRecord[]> {
    const limit = Math.min(Math.max(filter.limit ?? 100, 1), 500);
    return this.reader.list({ ...filter, limit });
  }
}
