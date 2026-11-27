import { Controller, Get, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { CurrentPrincipal, ParticipantAuth, Principal } from '@app/auth';
import { ListEventsQuery } from '../queries/list-events.query';

/** Rattrapage des événements d'un participant (complément des webhooks, garantie « aucune perte »). */
@Controller('v1/events')
export class EventsController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  @ParticipantAuth('payments:read')
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query('after') after?: string,
    @Query('limit') limit?: string,
  ) {
    if (principal.kind !== 'participant') return { items: [] };
    const items = await this.queryBus.execute(
      new ListEventsQuery(
        principal.participantId,
        Number(after ?? 0) || 0,
        Number(limit ?? 100) || 100,
      ),
    );
    return { items };
  }
}
