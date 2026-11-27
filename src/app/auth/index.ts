// Ce que la fonctionnalité Auth expose aux autres modules.
export type {
  Principal,
  ParticipantRole,
  OperatorRole,
} from './core/domain/entities/principal';
export { actorOf } from './core/domain/entities/principal';
export {
  assertCanView,
  assertCanCancel,
} from './core/domain/policies/payment-access.policy';
export { AUDIT_RECORDER } from './core/application/ports/audit-recorder.port';
export type {
  AuditRecorder,
  AuditEntry,
} from './core/application/ports/audit-recorder.port';
export {
  ParticipantAuth,
  OperatorAuth,
  SignedRequest,
  AuditAction,
  CurrentPrincipal,
} from './interface/decorators/auth.decorators';
export { AuthGuard } from './interface/guards/auth.guard';
export { AuthModule } from './auth.module';
