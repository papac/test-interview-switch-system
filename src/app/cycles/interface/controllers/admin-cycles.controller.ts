import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { Response } from 'express';
import {
  AuditAction,
  CurrentPrincipal,
  OperatorAuth,
  Principal,
} from '@app/auth';
import { SettlementFormat } from '../../core/application/ports/settlement-file-store.port';
import { Cycle } from '../../core/domain/entities/cycle.entity';
import { CloseCycleCommand } from '../commands/close-cycle.command';
import { SettleCycleCommand } from '../commands/settle-cycle.command';
import { toCycleView } from '../dtos/cycle.view';
import {
  GetCycleQuery,
  GetSettlementFileQuery,
  ListCyclesQuery,
} from '../queries/cycle.queries';

const FORMATS: Record<
  string,
  { format: SettlementFormat; contentType: string }
> = {
  json: { format: 'JSON', contentType: 'application/json' },
  csv: { format: 'CSV', contentType: 'text/csv' },
  usdc: { format: 'USDC_INSTRUCTION', contentType: 'application/json' },
};

const operatorId = (p: Principal) =>
  p.kind === 'operator' ? p.userId : 'unknown';

/**
 * Back-office des cycles : clôturer et confirmer le règlement (ops-settlement),
 * consulter (ops-viewer).
 */
@Controller('v1/admin/cycles')
export class AdminCyclesController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post('close')
  @HttpCode(200)
  @OperatorAuth('ops-settlement')
  @AuditAction('cycles.close')
  async close(@CurrentPrincipal() principal: Principal) {
    return toCycleView(
      await this.commandBus.execute<CloseCycleCommand, Cycle>(
        new CloseCycleCommand(operatorId(principal)),
      ),
    );
  }

  @Post(':id/settle')
  @HttpCode(200)
  @OperatorAuth('ops-settlement')
  @AuditAction('cycles.settle')
  async settle(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toCycleView(
      await this.commandBus.execute<SettleCycleCommand, Cycle>(
        new SettleCycleCommand(id, operatorId(principal)),
      ),
    );
  }

  @Get()
  @OperatorAuth('ops-viewer', 'ops-settlement', 'ops-risk', 'ops-auditor')
  async list(@Query('limit') limit?: string) {
    const cycles = await this.queryBus.execute<ListCyclesQuery, Cycle[]>(
      new ListCyclesQuery(Number(limit ?? 20) || 20),
    );
    return { items: cycles.map(toCycleView) };
  }

  @Get(':id')
  @OperatorAuth('ops-viewer', 'ops-settlement', 'ops-risk', 'ops-auditor')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return toCycleView(
      await this.queryBus.execute<GetCycleQuery, Cycle>(new GetCycleQuery(id)),
    );
  }

  @Get(':id/settlement-file')
  @OperatorAuth('ops-viewer', 'ops-settlement', 'ops-auditor')
  async settlementFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('format') format = 'json',
    @Res() res: Response,
  ) {
    const f = FORMATS[format] ?? FORMATS.json!;
    const file = await this.queryBus.execute<
      GetSettlementFileQuery,
      { content: string; sha256: string }
    >(new GetSettlementFileQuery(id, f.format));
    res
      .status(200)
      .type(f.contentType)
      .setHeader('x-content-sha256', file.sha256);
    res.send(file.content);
  }
}
