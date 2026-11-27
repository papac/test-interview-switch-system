import { Inject } from '@nestjs/common';
import { QueryHandler } from '@nestjs/cqrs';
import { Query } from '@vendor/interface/base-classes/query.base';
import { QueryHandlerBase } from '@vendor/interface/base-classes/query-handler.base';
import { AuditRecord } from '../../core/application/ports/audit-reader.port';
import { ListAuditService } from '../../core/application/services/list-audit.service';

export class ListAuditQuery extends Query {
  constructor(
    readonly outcome?: 'ALLOWED' | 'DENIED',
    readonly actorId?: string,
    readonly limit?: number,
  ) {
    super();
  }
}

@QueryHandler(ListAuditQuery)
export class ListAuditQueryHandler extends QueryHandlerBase<
  ListAuditQuery,
  AuditRecord[]
> {
  constructor(
    @Inject(ListAuditService) private readonly service: ListAuditService,
  ) {
    super();
  }

  handle(q: ListAuditQuery): Promise<AuditRecord[]> {
    return this.service.execute({
      outcome: q.outcome,
      actorId: q.actorId,
      limit: q.limit,
    });
  }
}
