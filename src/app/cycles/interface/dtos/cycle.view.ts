import { Cycle } from '../../core/domain/entities/cycle.entity';

export function toCycleView(c: Cycle) {
  return {
    id: c.id,
    seq: c.seq,
    status: c.status,
    closingStep: c.closingStep ?? null,
    openedAt: c.openedAt?.toISOString() ?? null,
    closingStartedAt: c.closingStartedAt?.toISOString() ?? null,
    closedAt: c.closedAt?.toISOString() ?? null,
    settledAt: c.settledAt?.toISOString() ?? null,
  };
}
