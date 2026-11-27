import { Controller, Get, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { CurrentPrincipal, ParticipantAuth, Principal } from '@app/auth';
import { ListEventsQuery } from '../queries/list-events.query';

/**
 * Permet à un participant de récupérer les événements qu'il a manqués, en plus
 * des webhooks : aucun événement n'est perdu.
 */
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
