import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Logger,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  CurrentPrincipal,
  OperatorAuth,
  Principal,
} from '@app/auth';
import {
  ParticipantView,
  toParticipantView,
} from '../../core/application/services/list-participants.service';
import {
  RegisterParticipantInput,
  RegisterParticipantResult,
} from '../../core/application/services/register-participant.service';
import { UpdateParticipantInput } from '../../core/application/services/update-participant.service';
import { Participant } from '../../core/domain/entities/participant.entity';
import {
  JoinOpenCycleCommand,
  ReactivateParticipantCommand,
  RegisterParticipantCommand,
  UpdateParticipantCommand,
} from '../commands/participant-admin.commands';
import { SuspendParticipantCommand } from '../commands/suspend-participant.command';
import {
  GetParticipantQuery,
  ListParticipantsQuery,
} from '../queries/list-participants.query';

const VIEWERS = [
  'ops-viewer',
  'ops-settlement',
  'ops-risk',
  'ops-auditor',
] as const;
type OpenCycle = { cycle: number; joined: boolean } | null;

/**
 * Participants côté back-office : les consulter (tous les opérateurs), les
 * inscrire et les modifier (ops-admin), les suspendre et les réactiver
 * (ops-risk). La limite et les soldes sont dans le module cycles, car ils
 * passent par Blnk (PUT :code/limit, GET positions).
 */
@Controller('v1/admin/participants')
export class AdminParticipantsController {
  private readonly logger = new Logger('participants');

  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  @Get()
  @OperatorAuth(...VIEWERS)
  async list() {
    const items = await this.queryBus.execute<
      ListParticipantsQuery,
      ParticipantView[]
    >(new ListParticipantsQuery());
    return { items };
  }

  @Get(':code')
  @OperatorAuth(...VIEWERS)
  get(@Param('code') code: string) {
    return this.queryBus.execute<GetParticipantQuery, ParticipantView>(
      new GetParticipantQuery(code),
    );
  }

  /**
   * Inscription : client Keycloak, fiche du participant, puis solde dans le
   * cycle ouvert. La réponse donne `clientId` et `clientSecret`, une seule
   * fois : le participant s'en sert pour obtenir son jeton (POST
   * /v1/auth/token). Si l'ouverture du solde échoue (pas de cycle ouvert, Blnk
   * indisponible), l'inscription reste valable : le solde sera créé à la
   * prochaine clôture, et `openCycle` vaut null.
   */
  @Post()
  @OperatorAuth('ops-admin')
  @AuditAction('participants.register')
  async register(
    @CurrentPrincipal() principal: Principal,
    @Body() body: RegisterParticipantInput,
  ) {
    const { participant: p, clientSecret } = await this.commandBus.execute<
      RegisterParticipantCommand,
      RegisterParticipantResult
    >(new RegisterParticipantCommand(body ?? ({} as RegisterParticipantInput)));
    await this.allowed(principal, 'participants.register', p.code);
    return {
      ...toParticipantView(p),
      clientId: p.keycloakClientId,
      clientSecret,
      openCycle: await this.joinOpenCycle(p.code),
    };
  }

  @Patch(':code')
  @OperatorAuth('ops-admin')
  @AuditAction('participants.update')
  async update(
    @CurrentPrincipal() principal: Principal,
    @Param('code') code: string,
    @Body() body: UpdateParticipantInput,
  ) {
    const p = await this.commandBus.execute<
      UpdateParticipantCommand,
      Participant
    >(new UpdateParticipantCommand(code, body ?? {}));
    await this.allowed(principal, 'participants.update', code);
    return toParticipantView(p);
  }

  @Post(':code/suspend')
  @HttpCode(200)
  @OperatorAuth('ops-risk')
  @AuditAction('participants.suspend')
  async suspend(
    @CurrentPrincipal() principal: Principal,
    @Param('code') code: string,
  ) {
    const p = await this.commandBus.execute<
      SuspendParticipantCommand,
      Participant
    >(new SuspendParticipantCommand(code));
    await this.allowed(principal, 'participants.suspend', code);
    return { participant: p.code, status: p.status };
  }

  /** Lève la suspension et redonne un solde dans le cycle ouvert si besoin. */
  @Post(':code/reactivate')
  @HttpCode(200)
  @OperatorAuth('ops-risk')
  @AuditAction('participants.reactivate')
  async reactivate(
    @CurrentPrincipal() principal: Principal,
    @Param('code') code: string,
  ) {
    const p = await this.commandBus.execute<
      ReactivateParticipantCommand,
      Participant
    >(new ReactivateParticipantCommand(code));
    await this.allowed(principal, 'participants.reactivate', code);
    return {
      participant: p.code,
      status: p.status,
      openCycle: await this.joinOpenCycle(p.code),
    };
  }

  private async joinOpenCycle(code: string): Promise<OpenCycle> {
    try {
      return await this.commandBus.execute<
        JoinOpenCycleCommand,
        { cycle: number; joined: boolean }
      >(new JoinOpenCycleCommand(code));
    } catch (e) {
      this.logger.warn(
        `participant ${code} not provisioned in the open cycle: ${(e as Error).message}`,
      );
      return null;
    }
  }

  private allowed(principal: Principal, action: string, resource: string) {
    return this.audit.record({
      actorType: 'operator',
      actorId: principal.kind === 'operator' ? principal.userId : 'unknown',
      action,
      resource,
      outcome: 'ALLOWED',
    });
  }
}
