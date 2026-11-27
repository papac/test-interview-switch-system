import { Body, Controller, HttpCode, Param, Post, Put } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  CurrentPrincipal,
  OperatorAuth,
  Principal,
} from '@app/auth';
import { Participant, SuspendParticipantCommand } from '@app/participants';
import { Inject } from '@nestjs/common';
import { DomainError } from '@vendor/domain';
import { AdjustLimitCommand } from '../commands/adjust-limit.command';

/**
 * Gestion du risque (ops-risk) : changer la limite d'un participant (prise en
 * compte tout de suite dans le cycle ouvert) et le suspendre. Ce contrôleur est
 * ici plutôt que dans participants, car auth dépend déjà de participants.
 */
@Controller('v1/admin/participants')
export class AdminLimitsController {
  constructor(
    private readonly commandBus: CommandBus,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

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
