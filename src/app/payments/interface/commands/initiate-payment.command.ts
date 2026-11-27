import { Inject } from '@nestjs/common';
import { CommandHandler } from '@nestjs/cqrs';
import { Command } from '@vendor/interface/base-classes/command.base';
import { CommandHandlerBase } from '@vendor/interface/base-classes/command-handler.base';
import {
  InitiatePaymentInput,
  InitiatePaymentResult,
  InitiatePaymentService,
} from '../../core/application/services/initiate-payment.service';

export class InitiatePaymentCommand extends Command {
  constructor(readonly input: InitiatePaymentInput) {
    super();
  }
}

@CommandHandler(InitiatePaymentCommand)
export class InitiatePaymentCommandHandler extends CommandHandlerBase<
  InitiatePaymentCommand,
  InitiatePaymentResult
> {
  constructor(
    @Inject(InitiatePaymentService)
    private readonly service: InitiatePaymentService,
  ) {
    super();
  }

  process(c: InitiatePaymentCommand): Promise<InitiatePaymentResult> {
    return this.service.execute(c.input);
  }
}
