// Surface publique de la fonctionnalité Audit.
export { AuditModule, AuditController } from './audit.module';
export type {
  AuditRecord,
  AuditFilter,
} from './core/application/ports/audit-reader.port';
