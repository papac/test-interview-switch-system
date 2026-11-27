import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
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
  ListParticipantsQuery,
  Participant,
  ParticipantView,
  SuspendParticipantCommand,
} from '@app/participants';
import { Inject } from '@nestjs/common';
import { DomainError } from '@vendor/domain';
import { AllPositionsView } from '../../core/application/services/get-position.service';
import { AdjustLimitCommand } from '../commands/adjust-limit.command';
import { ListPositionsQuery } from '../queries/get-position.query';

/**
 * Participants côté back-office : les lister et voir le solde de chacun
 * (tous les opérateurs), changer une limite (prise en compte tout de suite dans
 * le cycle ouvert) et suspendre (ops-risk). Ce contrôleur est ici plutôt que
 * dans participants, car auth dépend déjà de participants.
 */
@Controller('v1/admin/participants')
export class AdminLimitsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  @Get()
  @OperatorAuth('ops-viewer', 'ops-settlement', 'ops-risk', 'ops-auditor')
  async list() {
    const items = await this.queryBus.execute<
      ListParticipantsQuery,
      ParticipantView[]
    >(new ListParticipantsQuery());
    return { items };
  }

  /** Solde de chaque participant dans le cycle ouvert, lu dans Blnk. */
  @Get('positions')
  @OperatorAuth('ops-viewer', 'ops-settlement', 'ops-risk', 'ops-auditor')
  positions() {
    return this.queryBus.execute<ListPositionsQuery, AllPositionsView>(
      new ListPositionsQuery(),
    );
  }

  @Put(':code/limit')
  @OperatorAuth('ops-risk')
  @AuditAction('participants.limit')
  async setLimit(
    @CurrentPrincipal() principal: Principal,
    @Param('code') code: string,
    @Body() body: { limit?: unknown },
  ) {
    const raw = body?.limit;
    if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw <= 0)
      throw new DomainError(
        'VALIDATION_FAILED',
        'limit must be a positive integer (XOF)',
      );
    const r = await this.commandBus.execute(
      new AdjustLimitCommand(
        code,
        BigInt(raw),
        principal.kind === 'operator' ? principal.userId : 'unknown',
      ),
    );
    return { participant: code, cycle: r.cycleSeq, limit: r.limit.toString() };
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
    await this.audit.record({
      actorType: 'operator',
      actorId: principal.kind === 'operator' ? principal.userId : 'unknown',
      action: 'participants.suspend',
      resource: code,
      outcome: 'ALLOWED',
    });
    return { participant: p.code, status: p.status };
  }
}
