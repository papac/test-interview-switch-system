import { Inject } from '@nestjs/common';
import { CommandHandler } from '@nestjs/cqrs';
import { AUDIT_RECORDER, AuditRecorder } from '@app/auth';
import { Command } from '@vendor/interface/base-classes/command.base';
import { CommandHandlerBase } from '@vendor/interface/base-classes/command-handler.base';
import { SettleCycleService } from '../../core/application/services/settle-cycle.service';
import { Cycle } from '../../core/domain/entities/cycle.entity';

export class SettleCycleCommand extends Command {
  constructor(
    readonly cycleId: string,
    readonly actorId: string,
  ) {
    super();
  }
}

@CommandHandler(SettleCycleCommand)
export class SettleCycleCommandHandler extends CommandHandlerBase<
  SettleCycleCommand,
  Cycle
> {
  constructor(
    @Inject(SettleCycleService) private readonly service: SettleCycleService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {
    super();
  }

  async process(c: SettleCycleCommand): Promise<Cycle> {
    const cycle = await this.service.execute(c.cycleId);
    await this.audit.record({
      actorType: 'operator',
      actorId: c.actorId,
      action: 'cycles.settle',
      resource: cycle.id,
      outcome: 'ALLOWED',
    });
    return cycle;
  }
}
