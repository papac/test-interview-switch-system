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
export { PARTICIPANT_LOOKUP } from './core/application/ports/participant-lookup.port';
export type {
  ParticipantLookup,
  ParticipantIdentity,
} from './core/application/ports/participant-lookup.port';
export { AUDIT_RECORDER } from './core/application/ports/audit-recorder.port';
export type {
  AuditRecorder,
  AuditEntry,
} from './core/application/ports/audit-recorder.port';
export {
  ParticipantAuth,
  OperatorAuth,
  AuditAction,
  CurrentPrincipal,
} from './interface/decorators/auth.decorators';
export { AuthGuard } from './interface/guards/auth.guard';
export { AuthController } from './interface/controllers/auth.controller';
export { AuthModule } from './auth.module';
