import { Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  AuditAction,
  CurrentPrincipal,
  OperatorAuth,
  Principal,
} from '@app/auth';
import { ReplayEventCommand } from '../commands/replay-event.command';

@Controller('v1/admin/outbox')
export class AdminOutboxController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post(':id/replay')
  @OperatorAuth('ops-admin')
  @AuditAction('outbox.replay')
  replay(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.commandBus.execute(
      new ReplayEventCommand(
        id,
        principal.kind === 'operator' ? principal.userId : 'unknown',
      ),
    );
  }
}
