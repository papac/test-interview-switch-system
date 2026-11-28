import { Inject } from '@nestjs/common';
import { CommandHandler } from '@nestjs/cqrs';
import { JoinOpenCycleCommand } from '@app/participants';
import { CommandHandlerBase } from '@vendor/interface/base-classes/command-handler.base';
import { JoinOpenCycleService } from '../../core/application/services/join-open-cycle.service';

/** Envoyée par le module participants après une inscription ou une réactivation. */
@CommandHandler(JoinOpenCycleCommand)
export class JoinOpenCycleCommandHandler extends CommandHandlerBase<
  JoinOpenCycleCommand,
  { cycle: number; joined: boolean }
> {
  constructor(
    @Inject(JoinOpenCycleService)
    private readonly service: JoinOpenCycleService,
  ) {
    super();
  }
  process(c: JoinOpenCycleCommand) {
    return this.service.execute(c.code);
  }
}
