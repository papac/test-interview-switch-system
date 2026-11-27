import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import {
  CurrentPrincipal,
  ParticipantAuth,
  Principal,
  SignedRequest,
} from '@app/auth';
import { DomainError } from '@vendor/domain';
import { InitiatePaymentResult } from '../../core/application/services/initiate-payment.service';
import {
  Payment,
  PaymentStatus,
} from '../../core/domain/entities/payment.entity';
import { CancelPaymentCommand } from '../commands/cancel-payment.command';
import { InitiatePaymentCommand } from '../commands/initiate-payment.command';
import { parseInitiatePayment } from '../dtos/initiate-payment.dto';
import { toPaymentView } from '../dtos/payment.view';
import { GetPaymentQuery, ListPaymentsQuery } from '../queries/payment.queries';

const HTTP_STATUS = { ACCEPTED: 201, PENDING: 202, REJECTED: 422 } as const;

@Controller('v1/payments')
export class PaymentsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  /**
   * Accepté → 201, refusé → 422 (avec le motif), en attente parce que Blnk ne
   * répond pas → 202.
   */
  @Post()
  @ParticipantAuth('payments:send')
  @SignedRequest()
  async initiate(
    @CurrentPrincipal() principal: Principal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: Request & { rawBody?: Buffer },
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!idempotencyKey || idempotencyKey.length > 128)
      throw new DomainError(
        'VALIDATION_FAILED',
        'Idempotency-Key header is required (≤ 128 chars)',
      );
    const dto = parseInitiatePayment(body);
    const requestHash = createHash('sha256')
      .update(req.rawBody ?? Buffer.from(JSON.stringify(body)))
      .digest('base64url');
    const result: InitiatePaymentResult = await this.commandBus.execute(
      new InitiatePaymentCommand({
        principal,
        receiverCode: dto.receiver,
        amount: dto.amount,
        type: dto.type,
        externalRef: dto.externalRef,
        payer: dto.payer,
        payee: dto.payee,
        idempotencyKey,
        requestHash,
      }),
    );
    res.status(HTTP_STATUS[result.outcome]);
    const view = toPaymentView(result.payment);
    return result.outcome === 'REJECTED'
      ? { ...view, code: result.payment.rejectionReason }
      : view;
  }

  @Get(':id')
  @ParticipantAuth('payments:read')
  async get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toPaymentView(
      await this.queryBus.execute<GetPaymentQuery, Payment>(
        new GetPaymentQuery(principal, id),
      ),
    );
  }

  @Get()
  @ParticipantAuth('payments:read')
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query('cycle') cycleId?: string,
    @Query('status') status?: PaymentStatus,
    @Query('limit') limit?: string,
  ) {
    if (principal.kind !== 'participant') return { items: [] };
    const items = await this.queryBus.execute<ListPaymentsQuery, Payment[]>(
      new ListPaymentsQuery(
        principal.participantId,
        cycleId || undefined,
        status || undefined,
        Number(limit ?? 100) || 100,
      ),
    );
    return { items: items.map(toPaymentView) };
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ParticipantAuth('payments:cancel')
  @SignedRequest()
  async cancel(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toPaymentView(
      await this.commandBus.execute<CancelPaymentCommand, Payment>(
        new CancelPaymentCommand(principal, id),
      ),
    );
  }
}
