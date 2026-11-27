import { DataSource } from 'typeorm';
import { currentManager } from '@vendor/infrastructure/database/typeorm-transaction-runner';
import {
  CycleBalance,
  CycleRepository,
} from '../../../core/application/ports/cycle-repository.port';
import {
  ClosingStep,
  Cycle,
  CycleStatus,
} from '../../../core/domain/entities/cycle.entity';

type CycleRow = {
  id: string;
  seq: number;
  status: CycleStatus;
  closing_step: ClosingStep | null;
  opened_at: Date | null;
  closing_started_at: Date | null;
  closed_at: Date | null;
  settled_at: Date | null;
};

export const toCycle = (r: CycleRow): Cycle =>
  Cycle.restore({
    id: r.id,
    seq: Number(r.seq),
    status: r.status,
    closingStep: r.closing_step ?? undefined,
    openedAt: r.opened_at ?? undefined,
    closingStartedAt: r.closing_started_at ?? undefined,
    closedAt: r.closed_at ?? undefined,
    settledAt: r.settled_at ?? undefined,
  });

const toBalance = (r: any): CycleBalance => ({
  cycleId: r.cycle_id,
  participantId: r.participant_id,
  participantCode: r.code,
  blnkBalanceId: r.blnk_balance_id,
  grantedLimit: BigInt(r.granted_limit),
  limitAdjustments: Number(r.limit_adjustments),
});

/** Requêtes SQL explicites via le manager TypeORM de la transaction courante. */
export class TypeOrmCycleRepository implements CycleRepository {
  constructor(private readonly ds: DataSource) {}

  private q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return currentManager(this.ds).query(sql, params);
  }

  private async one(
    where: string,
    params: unknown[] = [],
  ): Promise<Cycle | null> {
    const rows = await this.q<CycleRow>(
      `SELECT * FROM cycles WHERE ${where} LIMIT 1`,
      params,
    );
    return rows[0] ? toCycle(rows[0]) : null;
  }

  findOpen() {
    return this.one(`status = 'OPEN'`);
  }
  findClosing() {
    return this.one(`status = 'CLOSING'`);
  }
  findPending() {
    return this.one(`status = 'PENDING'`);
  }
  findById(id: string) {
    return this.one(`id = $1`, [id]);
  }

  async list(limit: number): Promise<Cycle[]> {
    return (
      await this.q<CycleRow>(
        `SELECT * FROM cycles ORDER BY seq DESC LIMIT $1`,
        [limit],
      )
    ).map(toCycle);
  }

  async nextSeq(): Promise<number> {
    const [row] = await this.q<{ next: number }>(
      `SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM cycles`,
    );
    return Number(row!.next);
  }

  async save(c: Cycle): Promise<void> {
    const p = c.toProps();
    await this.q(
      `INSERT INTO cycles (id, seq, status, closing_step, opened_at, closing_started_at, closed_at, settled_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, closing_step = EXCLUDED.closing_step,
         opened_at = EXCLUDED.opened_at, closing_started_at = EXCLUDED.closing_started_at,
         closed_at = EXCLUDED.closed_at, settled_at = EXCLUDED.settled_at`,
      [
        p.id,
        p.seq,
        p.status,
        p.closingStep ?? null,
        p.openedAt ?? null,
        p.closingStartedAt ?? null,
        p.closedAt ?? null,
        p.settledAt ?? null,
      ],
    );
  }

  async balancesOf(cycleId: string): Promise<CycleBalance[]> {
    const rows = await this.q(
      `SELECT cb.*, p.code FROM cycle_balances cb JOIN participants p ON p.id = cb.participant_id
       WHERE cb.cycle_id = $1 ORDER BY p.code`,
      [cycleId],
    );
    return rows.map(toBalance);
  }

  async balanceOf(
    cycleId: string,
    participantId: string,
    lock?: 'update',
  ): Promise<CycleBalance | null> {
    const rows = await this.q(
      `SELECT cb.*, p.code FROM cycle_balances cb JOIN participants p ON p.id = cb.participant_id
       WHERE cb.cycle_id = $1 AND cb.participant_id = $2${lock === 'update' ? ' FOR UPDATE OF cb' : ''}`,
      [cycleId, participantId],
    );
    return rows[0] ? toBalance(rows[0]) : null;
  }

  async saveBalance(b: CycleBalance): Promise<void> {
    await this.q(
      `INSERT INTO cycle_balances (cycle_id, participant_id, blnk_balance_id, granted_limit, limit_adjustments)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (cycle_id, participant_id) DO UPDATE
         SET granted_limit = EXCLUDED.granted_limit, limit_adjustments = EXCLUDED.limit_adjustments`,
      [
        b.cycleId,
        b.participantId,
        b.blnkBalanceId,
        b.grantedLimit.toString(),
        b.limitAdjustments,
      ],
    );
  }
}
