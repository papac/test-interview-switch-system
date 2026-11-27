import { Controller, Get, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { OperatorAuth } from '@app/auth';
import { DomainError } from '@vendor/domain';
import { Payment } from '../../core/domain/entities/payment.entity';
import { toPaymentView } from '../dtos/payment.view';
import { FindPaymentByReferenceQuery } from '../queries/payment.queries';

/** Support et opérations : retrouver un paiement par sa référence (puis ses logs dans Grafana). */
@Controller('v1/admin/payments')
export class AdminPaymentsController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  @OperatorAuth('ops-viewer', 'ops-settlement', 'ops-risk', 'ops-admin')
  async byReference(@Query('reference') reference?: string) {
    if (!reference)
      throw new DomainError(
        'VALIDATION_FAILED',
        'reference query parameter is required',
      );
    return toPaymentView(
      await this.queryBus.execute<FindPaymentByReferenceQuery, Payment>(
        new FindPaymentByReferenceQuery(reference),
      ),
    );
  }
}
