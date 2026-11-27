import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { setLogField } from '@vendor/infrastructure/adapters/logger/context';
import { DomainError } from '@vendor/domain';
import { PARTICIPANT_DIRECTORY, ParticipantDirectory } from '@app/participants';
import {
  AUDIT_RECORDER,
  AuditRecorder,
} from '../../core/application/ports/audit-recorder.port';
import {
  OPERATOR_ROLES,
  OperatorRole,
  PARTICIPANT_ROLES,
  ParticipantRole,
  Principal,
} from '../../core/domain/entities/principal';
import {
  RequestSignatureVerifier,
  TokenClaims,
  TokenIntrospector,
  TokenVerifier,
} from '../../core/application/ports/token.ports';
import {
  AUDIT_ACTION,
  AUTH_REQUIREMENT,
  AuthRequirement,
  SIGNED_REQUEST,
} from '../decorators/auth-metadata';

export const TOKEN_VERIFIER = Symbol('TOKEN_VERIFIER');
export const TOKEN_INTROSPECTOR = Symbol('TOKEN_INTROSPECTOR');
export const SIGNATURE_VERIFIER = Symbol('SIGNATURE_VERIFIER');
export const AUTH_AUDIENCE = Symbol('AUTH_AUDIENCE');

/**
 * Chaîne d'authentification et d'autorisation (design §9) :
 * jeton signé valide → toujours actif chez Keycloak → identité (participant ou opérateur) → rôles → signature.
 * Tout refus d'autorisation est tracé dans le journal d'audit.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger('authz');

  constructor(
    private readonly reflector: Reflector,
    @Inject(TOKEN_VERIFIER) private readonly tokens: TokenVerifier,
    @Inject(TOKEN_INTROSPECTOR)
    private readonly introspector: TokenIntrospector,
    @Inject(SIGNATURE_VERIFIER)
    private readonly signatures: RequestSignatureVerifier,
    @Inject(PARTICIPANT_DIRECTORY)
    private readonly participants: ParticipantDirectory,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    @Inject(AUTH_AUDIENCE) private readonly audience: string,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const requirement = this.reflector.getAllAndOverride<
      AuthRequirement | undefined
    >(AUTH_REQUIREMENT, targets);
    if (!requirement) return true;
    const req = ctx.switchToHttp().getRequest();
    const action: string =
      this.reflector.getAllAndOverride<string>(AUDIT_ACTION, targets) ??
      `${req.method} ${req.route?.path ?? req.originalUrl}`;

    const token = /^Bearer (.+)$/.exec(req.headers?.authorization ?? '')?.[1];
    if (!token)
      throw new DomainError('UNAUTHENTICATED', 'missing bearer token');
    const claims = await this.tokens.verify(token);
    if (!(await this.introspector.isActive(token)))
      throw new DomainError('UNAUTHENTICATED', 'token is no longer active');

    if (requirement.kind === 'participant') {
      req.principal = await this.participantPrincipal(
        claims,
        requirement.roles,
        action,
      );
      if (this.reflector.getAllAndOverride<boolean>(SIGNED_REQUEST, targets)) {
        const p = await this.participants.findById(req.principal.participantId);
        await this.signatures.verify(
          {
            method: req.method,
            path: req.originalUrl,
            rawBody: req.rawBody ?? Buffer.alloc(0),
            headers: req.headers,
          },
          p!.jwksUrl,
        );
      }
    } else {
      req.principal = await this.operatorPrincipal(
        claims,
        requirement.roles,
        action,
      );
    }
    return true;
  }

  private async participantPrincipal(
    claims: TokenClaims,
    required: ParticipantRole[],
    action: string,
  ): Promise<Principal> {
    const clientId = claims.azp ?? '';
    const participant = clientId
      ? await this.participants.findByClientId(clientId)
      : null;
    if (!participant)
      return this.deny(
        { actorType: 'participant', actorId: clientId || 'unknown' },
        action,
        'not a participant client',
      );
    setLogField('participant', participant.code);
    const granted = (
      claims.resource_access?.[this.audience]?.roles ?? []
    ).filter((r): r is ParticipantRole =>
      PARTICIPANT_ROLES.includes(r as ParticipantRole),
    );
    const actor = {
      actorType: 'participant' as const,
      actorId: participant.code,
    };
    const missing = required.filter((r) => !granted.includes(r));
    if (missing.length)
      return this.deny(actor, action, `missing role ${missing.join(',')}`);
    if (
      required.some((r) => r === 'payments:send' || r === 'payments:cancel') &&
      !participant.canSend()
    ) {
      return this.deny(actor, action, 'participant suspended');
    }
    return {
      kind: 'participant',
      participantId: participant.id,
      participantCode: participant.code,
      clientId,
      roles: granted,
    };
  }

  private async operatorPrincipal(
    claims: TokenClaims,
    required: OperatorRole[],
    action: string,
  ): Promise<Principal> {
    const userId = claims.sub ?? 'unknown';
    const actor = { actorType: 'operator' as const, actorId: userId };
    const isParticipantClient = claims.azp
      ? (await this.participants.findByClientId(claims.azp)) !== null
      : false;
    if (isParticipantClient || !claims.preferred_username) {
      return this.deny(
        { actorType: 'participant', actorId: claims.azp ?? userId },
        action,
        'not an operator',
      );
    }
    const roles = (claims.realm_access?.roles ?? []).filter(
      (r): r is OperatorRole => OPERATOR_ROLES.includes(r as OperatorRole),
    );
    if (!required.some((r) => roles.includes(r)))
      return this.deny(actor, action, `requires one of ${required.join(',')}`);
    return {
      kind: 'operator',
      userId,
      username: claims.preferred_username,
      roles,
    };
  }

  private async deny(
    actor: { actorType: 'participant' | 'operator'; actorId: string },
    action: string,
    reason: string,
  ): Promise<never> {
    this.logger.warn(
      {
        event: 'authz.denied',
        actor_type: actor.actorType,
        actor_id: actor.actorId,
        action,
        reason,
      },
      'authz.denied',
    );
    await this.audit.record({ ...actor, action, outcome: 'DENIED', reason });
    throw new DomainError('FORBIDDEN', reason);
  }
}
