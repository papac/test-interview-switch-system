import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import {
  OperatorRole,
  ParticipantRole,
  Principal,
} from '../../core/domain/entities/principal';
import { AuthGuard } from '../guards/auth.guard';
import {
  AUDIT_ACTION,
  AUTH_REQUIREMENT,
  AuthRequirement,
  SIGNED_REQUEST,
} from './auth-metadata';

/** Route réservée aux participants (machine à machine) détenant tous les rôles listés. */
export const ParticipantAuth = (...roles: ParticipantRole[]) =>
  applyDecorators(
    SetMetadata(AUTH_REQUIREMENT, {
      kind: 'participant',
      roles,
    } satisfies AuthRequirement),
    UseGuards(AuthGuard),
  );

/** Route réservée aux opérateurs du back-office détenant l'un des rôles listés. */
export const OperatorAuth = (...roles: OperatorRole[]) =>
  applyDecorators(
    SetMetadata(AUTH_REQUIREMENT, {
      kind: 'operator',
      roles,
    } satisfies AuthRequirement),
    UseGuards(AuthGuard),
  );

/** Exige une requête signée par la clé du participant (intégrité + anti-rejeu). */
export const SignedRequest = () => SetMetadata(SIGNED_REQUEST, true);

/** Nom d'action utilisé dans le journal d'audit. */
export const AuditAction = (action: string) =>
  SetMetadata(AUDIT_ACTION, action);

export const CurrentPrincipal = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Principal => {
    return ctx.switchToHttp().getRequest().principal;
  },
);
