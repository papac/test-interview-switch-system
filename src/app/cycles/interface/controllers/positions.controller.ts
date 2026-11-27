import { Controller, Get } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { CurrentPrincipal, ParticipantAuth, Principal } from '@app/auth';
import { DomainError } from '@vendor/domain';
import { GetPositionQuery } from '../queries/get-position.query';

/** Position du participant appelant dans le cycle ouvert (lue dans Blnk). */
@Controller('v1/positions')
export class PositionsController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('current')
  @ParticipantAuth('payments:read')
  current(@CurrentPrincipal() principal: Principal) {
    if (principal.kind !== 'participant')
      throw new DomainError('FORBIDDEN', 'participant route');
    return this.queryBus.execute(new GetPositionQuery(principal.participantId));
  }
}
