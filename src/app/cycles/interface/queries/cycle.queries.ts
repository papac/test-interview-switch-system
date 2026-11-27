import { Inject } from '@nestjs/common';
import { QueryHandler } from '@nestjs/cqrs';
import { DomainError } from '@vendor/domain';
import { Query } from '@vendor/interface/base-classes/query.base';
import { QueryHandlerBase } from '@vendor/interface/base-classes/query-handler.base';
import {
  CYCLE_REPOSITORY,
  CycleRepository,
} from '../../core/application/ports/cycle-repository.port';
import {
  SETTLEMENT_FILE_STORE,
  SettlementFileStore,
  SettlementFormat,
} from '../../core/application/ports/settlement-file-store.port';
import { Cycle } from '../../core/domain/entities/cycle.entity';

export class ListCyclesQuery extends Query {
  constructor(readonly limit = 20) {
    super();
  }
}

export class GetCycleQuery extends Query {
  constructor(readonly cycleId: string) {
    super();
  }
}

export class GetSettlementFileQuery extends Query {
  constructor(
    readonly cycleId: string,
    readonly format: SettlementFormat,
  ) {
    super();
  }
}

@QueryHandler(ListCyclesQuery)
export class ListCyclesQueryHandler extends QueryHandlerBase<
  ListCyclesQuery,
  Cycle[]
> {
  constructor(
    @Inject(CYCLE_REPOSITORY) private readonly cycles: CycleRepository,
  ) {
    super();
  }
  handle(q: ListCyclesQuery) {
    return this.cycles.list(Math.min(Math.max(q.limit, 1), 200));
  }
}

@QueryHandler(GetCycleQuery)
export class GetCycleQueryHandler extends QueryHandlerBase<
  GetCycleQuery,
  Cycle
> {
  constructor(
    @Inject(CYCLE_REPOSITORY) private readonly cycles: CycleRepository,
  ) {
    super();
  }
  async handle(q: GetCycleQuery) {
    const c = await this.cycles.findById(q.cycleId);
    if (!c) throw new DomainError('NOT_FOUND', `cycle ${q.cycleId} not found`);
    return c;
  }
}

@QueryHandler(GetSettlementFileQuery)
export class GetSettlementFileQueryHandler extends QueryHandlerBase<
  GetSettlementFileQuery,
  { content: string; sha256: string }
> {
  constructor(
    @Inject(SETTLEMENT_FILE_STORE) private readonly files: SettlementFileStore,
  ) {
    super();
  }
  async handle(q: GetSettlementFileQuery) {
    const f = await this.files.find(q.cycleId, q.format);
    if (!f)
      throw new DomainError(
        'NOT_FOUND',
        `no ${q.format} settlement file for cycle ${q.cycleId}`,
      );
    return f;
  }
}
