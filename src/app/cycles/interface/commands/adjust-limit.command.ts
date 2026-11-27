import { Inject } from '@nestjs/common';
import { CommandHandler } from '@nestjs/cqrs';
import { AUDIT_RECORDER, AuditRecorder } from '@app/auth';
import { Command } from '@vendor/interface/base-classes/command.base';
import { CommandHandlerBase } from '@vendor/interface/base-classes/command-handler.base';
import { AdjustLimitService } from '../../core/application/services/adjust-limit.service';

export class AdjustLimitCommand extends Command {
  constructor(
    readonly code: string,
    readonly newLimit: bigint,
    readonly actorId: string,
  ) {
    super();
  }
}

@CommandHandler(AdjustLimitCommand)
export class AdjustLimitCommandHandler extends CommandHandlerBase<
  AdjustLimitCommand,
  { cycleSeq: number; limit: bigint }
> {
  constructor(
    @Inject(AdjustLimitService) private readonly service: AdjustLimitService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {
    super();
  }

  async process(c: AdjustLimitCommand) {
    const result = await this.service.execute({
      code: c.code,
      newLimit: c.newLimit,
    });
    await this.audit.record({
      actorType: 'operator',
      actorId: c.actorId,
      action: 'participants.limit',
      resource: c.code,
      outcome: 'ALLOWED',
      reason: `limit=${c.newLimit}`,
    });
    return result;
  }
}
