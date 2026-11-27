import {
  OperatorRole,
  ParticipantRole,
} from '../../core/domain/entities/principal';

export const AUTH_REQUIREMENT = 'switch:auth';
export const SIGNED_REQUEST = 'switch:signed';
export const AUDIT_ACTION = 'switch:audit-action';

export type AuthRequirement =
  | { kind: 'participant'; roles: ParticipantRole[] }
  | { kind: 'operator'; roles: OperatorRole[] };
