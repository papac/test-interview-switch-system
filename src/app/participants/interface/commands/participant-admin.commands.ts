import { Inject } from '@nestjs/common';
import { CommandHandler } from '@nestjs/cqrs';
import { Command } from '@vendor/interface/base-classes/command.base';
import { CommandHandlerBase } from '@vendor/interface/base-classes/command-handler.base';
import {
  RegisterParticipantInput,
  RegisterParticipantResult,
  RegisterParticipantService,
} from '../../core/application/services/register-participant.service';
import {
  ReactivateParticipantService,
  UpdateParticipantInput,
  UpdateParticipantService,
} from '../../core/application/services/update-participant.service';
import { Participant } from '../../core/domain/entities/participant.entity';

export class RegisterParticipantCommand extends Command {
  constructor(readonly input: RegisterParticipantInput) {
    super();
  }
}

export class UpdateParticipantCommand extends Command {
  constructor(
    readonly code: string,
    readonly input: UpdateParticipantInput,
  ) {
    super();
  }
}

export class ReactivateParticipantCommand extends Command {
  constructor(readonly code: string) {
    super();
  }
}

/**
 * Demande au module cycles de faire entrer un participant dans le cycle ouvert
 * (traitée par JoinOpenCycleCommandHandler dans cycles). Déclarée ici pour que
 * participants n'ait pas à dépendre de cycles.
 */
export class JoinOpenCycleCommand extends Command {
  constructor(readonly code: string) {
    super();
  }
}

@CommandHandler(RegisterParticipantCommand)
export class RegisterParticipantCommandHandler extends CommandHandlerBase<
  RegisterParticipantCommand,
  RegisterParticipantResult
> {
  constructor(
    @Inject(RegisterParticipantService)
    private readonly service: RegisterParticipantService,
  ) {
    super();
  }
  process(c: RegisterParticipantCommand) {
    return this.service.execute(c.input);
  }
}

@CommandHandler(UpdateParticipantCommand)
export class UpdateParticipantCommandHandler extends CommandHandlerBase<
  UpdateParticipantCommand,
  Participant
> {
  constructor(
    @Inject(UpdateParticipantService)
    private readonly service: UpdateParticipantService,
  ) {
    super();
  }
  process(c: UpdateParticipantCommand) {
    return this.service.execute(c.code, c.input);
  }
}

@CommandHandler(ReactivateParticipantCommand)
export class ReactivateParticipantCommandHandler extends CommandHandlerBase<
  ReactivateParticipantCommand,
  Participant
> {
  constructor(
    @Inject(ReactivateParticipantService)
    private readonly service: ReactivateParticipantService,
  ) {
    super();
  }
  process(c: ReactivateParticipantCommand) {
    return this.service.execute(c.code);
  }
}
