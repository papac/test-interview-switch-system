import { Global, Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { AUDIT_RECORDER } from '@app/auth';
import { auditProviders } from './audit.provider';

/** Global : le guard d'autorisation de n'importe quelle fonctionnalité trace ses refus ici. */
@Global()
@Module({
  imports: [CqrsModule],
  providers: auditProviders,
  exports: [AUDIT_RECORDER],
})
export class AuditModule {}

export { AuditController } from './interface/controllers/audit.controller';
