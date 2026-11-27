import { Inject } from '@nestjs/common';
import { QueryHandler } from '@nestjs/cqrs';
import type { Principal } from '@app/auth';
import { Query } from '@vendor/interface/base-classes/query.base';
import { QueryHandlerBase } from '@vendor/interface/base-classes/query-handler.base';
import { GetPaymentService } from '../../core/application/services/get-payment.service';
import {
  Payment,
  PaymentStatus,
} from '../../core/domain/entities/payment.entity';

export class GetPaymentQuery extends Query {
  constructor(
    readonly principal: Principal,
    readonly paymentId: string,
  ) {
    super();
  }
}

export class ListPaymentsQuery extends Query {
  constructor(
    readonly participantId: string,
    readonly cycleId?: string,
    readonly status?: PaymentStatus,
    readonly limit = 100,
  ) {
    super();
  }
}

export class FindPaymentByReferenceQuery extends Query {
  constructor(readonly reference: string) {
    super();
  }
}

@QueryHandler(GetPaymentQuery)
export class GetPaymentQueryHandler extends QueryHandlerBase<
  GetPaymentQuery,
  Payment
> {
  constructor(
    @Inject(GetPaymentService) private readonly service: GetPaymentService,
  ) {
    super();
  }
  handle(q: GetPaymentQuery) {
    return this.service.execute({
      principal: q.principal,
      paymentId: q.paymentId,
    });
  }
}

@QueryHandler(ListPaymentsQuery)
export class ListPaymentsQueryHandler extends QueryHandlerBase<
  ListPaymentsQuery,
  Payment[]
> {
  constructor(
    @Inject(GetPaymentService) private readonly service: GetPaymentService,
  ) {
    super();
  }
  handle(q: ListPaymentsQuery) {
    return this.service.list({
      participantId: q.participantId,
      cycleId: q.cycleId,
      status: q.status,
      limit: q.limit,
    });
  }
}

@QueryHandler(FindPaymentByReferenceQuery)
export class FindPaymentByReferenceQueryHandler extends QueryHandlerBase<
  FindPaymentByReferenceQuery,
  Payment
> {
  constructor(
    @Inject(GetPaymentService) private readonly service: GetPaymentService,
  ) {
    super();
  }
  handle(q: FindPaymentByReferenceQuery) {
    return this.service.byReference(q.reference);
  }
}
