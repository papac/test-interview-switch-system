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

/**
 * Route réservée aux participants (appels serveur à serveur) qui ont tous les
 * rôles listés.
 */
export const ParticipantAuth = (...roles: ParticipantRole[]) =>
  applyDecorators(
    SetMetadata(AUTH_REQUIREMENT, {
      kind: 'participant',
      roles,
    } satisfies AuthRequirement),
    UseGuards(AuthGuard),
  );

/**
 * Route réservée aux opérateurs du back-office qui ont au moins un des rôles
 * listés.
 */
export const OperatorAuth = (...roles: OperatorRole[]) =>
  applyDecorators(
    SetMetadata(AUTH_REQUIREMENT, {
      kind: 'operator',
      roles,
    } satisfies AuthRequirement),
    UseGuards(AuthGuard),
  );

/**
 * Exige une requête signée avec la clé du participant (contenu non modifié, pas
 * de rejeu).
 */
export const SignedRequest = () => SetMetadata(SIGNED_REQUEST, true);

/** Nom de l'action écrit dans le journal d'audit. */
export const AuditAction = (action: string) =>
  SetMetadata(AUDIT_ACTION, action);

export const CurrentPrincipal = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Principal => {
    return ctx.switchToHttp().getRequest().principal;
  },
);
