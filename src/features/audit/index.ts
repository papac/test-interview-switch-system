// Surface publique de la fonctionnalité Audit.
export { AuditModule, AuditController } from './infrastructure/audit.module';
export type { AuditRecord, AuditFilter } from './application/audit-reader.port';
