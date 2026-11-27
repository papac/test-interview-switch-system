import { Global, Module } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DATA_SOURCE } from '../../../shared/infrastructure/database/database.module';
import { AUDIT_RECORDER } from '../../auth';
import { AUDIT_READER, AuditReader } from '../application/audit-reader.port';
import { ListAuditUseCase } from '../application/list-audit.use-case';
import { TypeOrmAuditRecorder } from './typeorm-audit.recorder';

/** Global : le guard d'autorisation de n'importe quelle fonctionnalité trace ses refus ici. */
@Global()
@Module({
  providers: [
    { provide: TypeOrmAuditRecorder, useFactory: (ds: DataSource) => new TypeOrmAuditRecorder(ds), inject: [DATA_SOURCE] },
    { provide: AUDIT_RECORDER, useExisting: TypeOrmAuditRecorder },
    { provide: AUDIT_READER, useExisting: TypeOrmAuditRecorder },
    { provide: ListAuditUseCase, useFactory: (r: AuditReader) => new ListAuditUseCase(r), inject: [AUDIT_READER] },
  ],
  exports: [AUDIT_RECORDER, ListAuditUseCase],
})
export class AuditModule {}

export { AuditController } from './audit.controller';
