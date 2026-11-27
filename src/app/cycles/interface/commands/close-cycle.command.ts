import { Inject } from '@nestjs/common';
import { CommandHandler } from '@nestjs/cqrs';
import { AUDIT_RECORDER, AuditRecorder } from '@app/auth';
import { Command } from '@vendor/interface/base-classes/command.base';
import { CommandHandlerBase } from '@vendor/interface/base-classes/command-handler.base';
import { CloseCycleService } from '../../core/application/services/close-cycle.service';
import { Cycle } from '../../core/domain/entities/cycle.entity';

export class CloseCycleCommand extends Command {
  constructor(readonly actorId: string) {
    super();
  }
}

@CommandHandler(CloseCycleCommand)
export class CloseCycleCommandHandler extends CommandHandlerBase<
  CloseCycleCommand,
  Cycle
> {
  constructor(
    @Inject(CloseCycleService) private readonly service: CloseCycleService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {
    super();
  }

  async process(c: CloseCycleCommand): Promise<Cycle> {
    const cycle = await this.service.execute({
      trigger: 'OPERATOR',
      actorId: c.actorId,
    });
    await this.audit.record({
      actorType: 'operator',
      actorId: c.actorId,
      action: 'cycles.close',
      resource: cycle.id,
      outcome: 'ALLOWED',
    });
    return cycle;
  }
}
