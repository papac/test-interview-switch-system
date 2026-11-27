import { Inject } from '@nestjs/common';
import { CommandHandler } from '@nestjs/cqrs';
import { Command } from '@vendor/interface/base-classes/command.base';
import { CommandHandlerBase } from '@vendor/interface/base-classes/command-handler.base';
import { SuspendParticipantService } from '../../core/application/services/suspend-participant.service';
import { Participant } from '../../core/domain/entities/participant.entity';

export class SuspendParticipantCommand extends Command {
  constructor(readonly code: string) {
    super();
  }
}

@CommandHandler(SuspendParticipantCommand)
export class SuspendParticipantCommandHandler extends CommandHandlerBase<
  SuspendParticipantCommand,
  Participant
> {
  constructor(
    @Inject(SuspendParticipantService)
    private readonly service: SuspendParticipantService,
  ) {
    super();
  }
  process(c: SuspendParticipantCommand) {
    return this.service.execute(c.code);
  }
}
