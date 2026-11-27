import { Controller, Get, Inject, Query } from '@nestjs/common';
import { OperatorAuth } from '../../auth';
import { ListAuditUseCase } from '../application/list-audit.use-case';

@Controller('v1/admin/audit')
export class AuditController {
  constructor(@Inject(ListAuditUseCase) private readonly listAudit: ListAuditUseCase) {}

  @Get()
  @OperatorAuth('ops-auditor')
  async list(@Query('outcome') outcome?: string, @Query('actorId') actorId?: string, @Query('limit') limit?: string) {
    const items = await this.listAudit.execute({
      outcome: outcome === 'ALLOWED' || outcome === 'DENIED' ? outcome : undefined,
      actorId: actorId || undefined,
      limit: limit ? Number(limit) : undefined,
    });
    return { items };
  }
}
