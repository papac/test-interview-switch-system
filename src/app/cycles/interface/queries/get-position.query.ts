import { Inject } from '@nestjs/common';
import { QueryHandler } from '@nestjs/cqrs';
import { Query } from '@vendor/interface/base-classes/query.base';
import { QueryHandlerBase } from '@vendor/interface/base-classes/query-handler.base';
import {
  AllPositionsView,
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

/** Solde de chaque participant dans le cycle ouvert (back-office). */
export class ListPositionsQuery extends Query {}

@QueryHandler(ListPositionsQuery)
export class ListPositionsQueryHandler extends QueryHandlerBase<
  ListPositionsQuery,
  AllPositionsView
> {
  constructor(
    @Inject(GetPositionService) private readonly service: GetPositionService,
  ) {
    super();
  }
  handle() {
    return this.service.all();
  }
}
