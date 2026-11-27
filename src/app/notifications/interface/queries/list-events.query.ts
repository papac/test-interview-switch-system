import { Inject } from '@nestjs/common';
import { QueryHandler } from '@nestjs/cqrs';
import { Query } from '@vendor/interface/base-classes/query.base';
import { QueryHandlerBase } from '@vendor/interface/base-classes/query-handler.base';
import {
  EVENT_FEED,
  EventFeed,
} from '../../core/application/ports/event-feed.port';
import { EventEnvelope } from '../../core/domain/entities/outbox-event';

export class ListEventsQuery extends Query {
  constructor(
    readonly participantId: string,
    readonly afterSeq: number,
    readonly limit: number,
  ) {
    super();
  }
}

@QueryHandler(ListEventsQuery)
export class ListEventsQueryHandler extends QueryHandlerBase<
  ListEventsQuery,
  EventEnvelope[]
> {
  constructor(@Inject(EVENT_FEED) private readonly feed: EventFeed) {
    super();
  }

  handle(q: ListEventsQuery): Promise<EventEnvelope[]> {
    return this.feed.listForParticipant(
      q.participantId,
      Math.max(0, q.afterSeq),
      Math.min(Math.max(q.limit, 1), 500),
    );
  }
}
