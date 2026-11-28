import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  AuditAction,
  CurrentPrincipal,
  OperatorAuth,
  Principal,
} from '@app/auth';
import { DomainError } from '@vendor/domain';
import {
  AllPositionsView,
  PositionView,
} from '../../core/application/services/get-position.service';
import { AdjustLimitCommand } from '../commands/adjust-limit.command';
import {
  GetParticipantPositionQuery,
  ListPositionsQuery,
} from '../queries/get-position.query';

/**
 * La partie des routes /v1/admin/participants qui passe par Blnk : les soldes
 * du cycle ouvert, de tous ou d'un seul participant (tous les opérateurs) et le changement de limite (ops-risk,
 * pris en compte tout de suite dans le cycle ouvert). Le reste (liste, détail,
 * inscription, suspension…) est dans le module participants.
 * Ce contrôleur doit être enregistré avant AdminParticipantsController, pour
 * que GET positions passe avant GET :code.
 */
@Controller('v1/admin/participants')
export class AdminLimitsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  /** Solde de chaque participant dans le cycle ouvert, lu dans Blnk. */
  @Get('positions')
  @OperatorAuth('ops-viewer', 'ops-settlement', 'ops-risk', 'ops-auditor')
  positions() {
    return this.queryBus.execute<ListPositionsQuery, AllPositionsView>(
      new ListPositionsQuery(),
    );
  }

  /** Solde d'un participant dans le cycle ouvert, lu dans Blnk. */
  @Get(':code/position')
  @OperatorAuth('ops-viewer', 'ops-settlement', 'ops-risk', 'ops-auditor')
  position(@Param('code') code: string) {
    return this.queryBus.execute<
      GetParticipantPositionQuery,
      { participant: string } & PositionView
    >(new GetParticipantPositionQuery(code));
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
}
