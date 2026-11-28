import { Inject } from '@nestjs/common';
import { QueryHandler } from '@nestjs/cqrs';
import { Query } from '@vendor/interface/base-classes/query.base';
import { QueryHandlerBase } from '@vendor/interface/base-classes/query-handler.base';
import { GetParticipantService } from '../../core/application/services/get-participant.service';
import {
  ListParticipantsService,
  ParticipantView,
  toParticipantView,
} from '../../core/application/services/list-participants.service';

export class ListParticipantsQuery extends Query {}

export class GetParticipantQuery extends Query {
  constructor(readonly code: string) {
    super();
  }
}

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

@QueryHandler(GetParticipantQuery)
export class GetParticipantQueryHandler extends QueryHandlerBase<
  GetParticipantQuery,
  ParticipantView
> {
  constructor(
    @Inject(GetParticipantService)
    private readonly service: GetParticipantService,
  ) {
    super();
  }
  async handle(q: GetParticipantQuery) {
    return toParticipantView(await this.service.byCode(q.code));
  }
}
