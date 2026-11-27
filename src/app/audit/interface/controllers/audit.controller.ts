import { Controller, Get, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { OperatorAuth } from '@app/auth';
import { ListAuditQuery } from '../queries/list-audit.query';

@Controller('v1/admin/audit')
export class AuditController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  @OperatorAuth('ops-auditor')
  async list(
    @Query('outcome') outcome?: string,
    @Query('actorId') actorId?: string,
    @Query('limit') limit?: string,
  ) {
    const items = await this.queryBus.execute(
      new ListAuditQuery(
        outcome === 'ALLOWED' || outcome === 'DENIED' ? outcome : undefined,
        actorId || undefined,
        limit ? Number(limit) : undefined,
      ),
    );
    return { items };
  }
}
