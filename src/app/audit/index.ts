// Ce que la fonctionnalité Audit expose aux autres modules.
export { AuditModule, AuditController } from './audit.module';
export type {
  AuditRecord,
  AuditFilter,
} from './core/application/ports/audit-reader.port';
