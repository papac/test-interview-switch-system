import { Inject } from '@nestjs/common';
import { QueryHandler } from '@nestjs/cqrs';
import { Query } from '@vendor/interface/base-classes/query.base';
import { QueryHandlerBase } from '@vendor/interface/base-classes/query-handler.base';
import {
  GetPositionService,
  PositionView,
} from '../../core/application/services/get-position.service';

export class GetPositionQuery extends Query {
  constructor(readonly participantId: string) {
    super();
  }
}

@QueryHandler(GetPositionQuery)
export class GetPositionQueryHandler extends QueryHandlerBase<
  GetPositionQuery,
  PositionView
> {
  constructor(
    @Inject(GetPositionService) private readonly service: GetPositionService,
  ) {
    super();
  }
  handle(q: GetPositionQuery) {
    return this.service.execute(q.participantId);
  }
}
