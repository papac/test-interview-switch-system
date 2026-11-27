// Surface publique de la fonctionnalité Auth.
export type { Principal, ParticipantRole, OperatorRole } from './application/principal';
export { actorOf } from './application/principal';
export { assertCanView, assertCanCancel } from './application/authorize';
export { AUDIT_RECORDER } from './application/audit-recorder.port';
export type { AuditRecorder, AuditEntry } from './application/audit-recorder.port';
export { ParticipantAuth, OperatorAuth, SignedRequest, AuditAction, CurrentPrincipal } from './infrastructure/decorators';
export { AuthGuard } from './infrastructure/auth.guard';
export { AuthModule } from './infrastructure/auth.module';
