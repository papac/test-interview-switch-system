import { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DATA_SOURCE } from '@vendor/infrastructure/database/database.module';
import { AUDIT_RECORDER } from '@app/auth';
import {
  AUDIT_READER,
  AuditReader,
} from './core/application/ports/audit-reader.port';
import { ListAuditService } from './core/application/services/list-audit.service';
import { TypeOrmAuditRepository } from './infrastructure/persistence/repositories/audit.repository';
import { ListAuditQueryHandler } from './interface/queries/list-audit.query';

export const auditRepositoryProvider: Provider = {
  provide: TypeOrmAuditRepository,
  useFactory: (ds: DataSource) => new TypeOrmAuditRepository(ds),
  inject: [DATA_SOURCE],
};

export const listAuditServiceProvider: Provider = {
  provide: ListAuditService,
  useFactory: (reader: AuditReader) => new ListAuditService(reader),
  inject: [AUDIT_READER],
};

export const auditProviders: Provider[] = [
  auditRepositoryProvider,
  { provide: AUDIT_RECORDER, useExisting: TypeOrmAuditRepository },
  { provide: AUDIT_READER, useExisting: TypeOrmAuditRepository },
  listAuditServiceProvider,
  // Les gestionnaires CQRS sont déclarés comme classes : le bus les trouve
  // grâce à leurs décorateurs.
  ListAuditQueryHandler,
];
