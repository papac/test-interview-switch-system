import { Global, Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { AUDIT_RECORDER } from '@app/auth';
import { auditProviders } from './audit.provider';

/**
 * Module global : le guard de n'importe quelle fonctionnalité y note ses refus.
 */
@Global()
@Module({
  imports: [CqrsModule],
  providers: auditProviders,
  exports: [AUDIT_RECORDER],
})
export class AuditModule {}

export { AuditController } from './interface/controllers/audit.controller';
