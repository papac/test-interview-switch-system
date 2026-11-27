import { Inject } from '@nestjs/common';
import { CommandHandler } from '@nestjs/cqrs';
import type { Principal } from '@app/auth';
import { Command } from '@vendor/interface/base-classes/command.base';
import { CommandHandlerBase } from '@vendor/interface/base-classes/command-handler.base';
import { CancelPaymentService } from '../../core/application/services/cancel-payment.service';
import { Payment } from '../../core/domain/entities/payment.entity';

export class CancelPaymentCommand extends Command {
  constructor(
    readonly principal: Principal,
    readonly paymentId: string,
  ) {
    super();
  }
}

@CommandHandler(CancelPaymentCommand)
export class CancelPaymentCommandHandler extends CommandHandlerBase<
  CancelPaymentCommand,
  Payment
> {
  constructor(
    @Inject(CancelPaymentService)
    private readonly service: CancelPaymentService,
  ) {
    super();
  }

  process(c: CancelPaymentCommand): Promise<Payment> {
    return this.service.execute({
      principal: c.principal,
      paymentId: c.paymentId,
    });
  }
}
