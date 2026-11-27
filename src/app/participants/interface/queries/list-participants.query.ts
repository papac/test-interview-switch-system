import { Inject } from '@nestjs/common';
import { QueryHandler } from '@nestjs/cqrs';
import { Query } from '@vendor/interface/base-classes/query.base';
import { QueryHandlerBase } from '@vendor/interface/base-classes/query-handler.base';
import {
  ListParticipantsService,
  ParticipantView,
} from '../../core/application/services/list-participants.service';

export class ListParticipantsQuery extends Query {}

@QueryHandler(ListParticipantsQuery)
export class ListParticipantsQueryHandler extends QueryHandlerBase<
  ListParticipantsQuery,
  ParticipantView[]
> {
  constructor(
    @Inject(ListParticipantsService)
    private readonly service: ListParticipantsService,
  ) {
    super();
  }
  handle() {
    return this.service.execute();
  }
}
