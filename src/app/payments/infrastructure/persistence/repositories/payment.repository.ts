import { DataSource } from 'typeorm';
import { currentContext } from '@vendor/infrastructure/adapters/logger/context';
import { currentManager } from '@vendor/infrastructure/database/typeorm-transaction-runner';
import {
  PaymentFilter,
  PaymentRepository,
} from '../../../core/application/ports/payment-repository.port';
import {
  Payment,
  PaymentStatus,
} from '../../../core/domain/entities/payment.entity';

const SELECT = `SELECT p.*, s.code AS sender_code FROM payments p JOIN participants s ON s.id = p.sender_id`;

const toPayment = (r: any): Payment =>
  Payment.restore({
    id: r.id,
    reference: r.reference,
    senderId: r.sender_id,
    senderCode: r.sender_code,
    receiverId: r.receiver_id,
    receiverCode: r.receiver_code,
    amount: BigInt(r.amount),
    currency: r.currency,
    type: r.type,
    status: r.status,
    cycleId: r.cycle_id,
    idempotencyKey: r.idempotency_key,
    requestHash: r.request_hash,
    externalRef: r.external_ref ?? undefined,
    ledgerTxnId: r.ledger_txn_id ?? undefined,
    cancelLedgerTxnId: r.cancel_ledger_txn_id ?? undefined,
    rejectionReason: r.rejection_reason ?? undefined,
    payer: r.payer ?? undefined,
    payee: r.payee ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });

export class TypeOrmPaymentRepository implements PaymentRepository {
  constructor(private readonly ds: DataSource) {}

  private q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return currentManager(this.ds).query(sql, params);
  }

  async nextReferenceSeq(): Promise<number> {
    const [row] = await this.q<{ n: string }>(
      `SELECT nextval('payment_ref_seq') AS n`,
    );
    return Number(row!.n);
  }

  /**
   * Avec ON CONFLICT DO NOTHING, Postgres attend la fin d'une insertion en
   * cours avec la même clé avant de conclure au conflit.
   */
  async insert(p: Payment): Promise<'INSERTED' | 'CONFLICT'> {
    const x = p.toProps();
    const rows = await this.q(
      `INSERT INTO payments (id, reference, sender_id, receiver_id, receiver_code, amount, currency, type, status, cycle_id,
                             idempotency_key, request_hash, external_ref, rejection_reason, payer, payee, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT ON CONSTRAINT payments_sender_idempotency DO NOTHING
       RETURNING id`,
      [
        x.id,
        x.reference,
        x.senderId,
        x.receiverId,
        x.receiverCode,
        x.amount.toString(),
        x.currency,
        x.type,
        x.status,
        x.cycleId,
        x.idempotencyKey,
        x.requestHash,
        x.externalRef ?? null,
        x.rejectionReason ?? null,
        x.payer ? JSON.stringify(x.payer) : null,
        x.payee ? JSON.stringify(x.payee) : null,
        x.createdAt,
        x.updatedAt,
      ],
    );
    if (rows.length === 0) return 'CONFLICT';
    await this.writeHistory(p);
    return 'INSERTED';
  }

  async findByIdempotency(senderId: string, key: string) {
    const rows = await this.q(
      `${SELECT} WHERE p.sender_id = $1 AND p.idempotency_key = $2`,
      [senderId, key],
    );
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async findById(id: string, lock?: 'update' | 'share') {
    const suffix =
      lock === 'update'
        ? ' FOR UPDATE OF p'
        : lock === 'share'
          ? ' FOR SHARE OF p'
          : '';
    const rows = await this.q(`${SELECT} WHERE p.id = $1${suffix}`, [id]);
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async findByReference(reference: string) {
    const rows = await this.q(`${SELECT} WHERE p.reference = $1`, [reference]);
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async save(p: Payment): Promise<void> {
    const x = p.toProps();
    await this.q(
      `UPDATE payments SET status = $2, ledger_txn_id = $3, cancel_ledger_txn_id = $4, rejection_reason = $5, updated_at = $6 WHERE id = $1`,
      [
        x.id,
        x.status,
        x.ledgerTxnId ?? null,
        x.cancelLedgerTxnId ?? null,
        x.rejectionReason ?? null,
        x.updatedAt,
      ],
    );
    await this.writeHistory(p);
  }

  async list(f: PaymentFilter): Promise<Payment[]> {
    const params: unknown[] = [f.participantId];
    let where = `(p.sender_id = $1 OR p.receiver_id = $1)`;
    if (f.cycleId) where += ` AND p.cycle_id = $${params.push(f.cycleId)}`;
    if (f.status) where += ` AND p.status = $${params.push(f.status)}`;
    params.push(f.limit);
    return (
      await this.q(
        `${SELECT} WHERE ${where} ORDER BY p.created_at DESC LIMIT $${params.length}`,
        params,
      )
    ).map(toPayment);
  }

  async findStaleReceived(
    olderThan: Date,
    cycleId?: string,
  ): Promise<Payment[]> {
    const params: unknown[] = [olderThan];
    let where = `p.status = 'RECEIVED' AND p.created_at <= $1`;
    if (cycleId) where += ` AND p.cycle_id = $${params.push(cycleId)}`;
    return (
      await this.q(
        `${SELECT} WHERE ${where} ORDER BY p.created_at LIMIT 500`,
        params,
      )
    ).map(toPayment);
  }

  async listByCycle(
    cycleId: string,
    statuses: PaymentStatus[],
  ): Promise<Payment[]> {
    return (
      await this.q(`${SELECT} WHERE p.cycle_id = $1 AND p.status = ANY($2)`, [
        cycleId,
        statuses,
      ])
    ).map(toPayment);
  }

  async markCycle(
    cycleId: string,
    from: PaymentStatus,
    to: 'CLEARED' | 'SETTLED',
    at: Date,
  ): Promise<number> {
    const traceId = currentContext().trace_id ?? null;
    await this.q(
      `INSERT INTO payment_status_history (payment_id, from_status, to_status, at, trace_id)
       SELECT id, status, $3, $4, $5 FROM payments WHERE cycle_id = $1 AND status = $2`,
      [cycleId, from, to, at, traceId],
    );
    const [, affected] = (await this.q(
      `UPDATE payments SET status = $3, updated_at = $4 WHERE cycle_id = $1 AND status = $2`,
      [cycleId, from, to, at],
    )) as unknown as [unknown, number];
    return affected;
  }

  private async writeHistory(p: Payment): Promise<void> {
    const traceId = currentContext().trace_id ?? null;
    for (const t of p.pullTransitions()) {
      await this.q(
        `INSERT INTO payment_status_history (payment_id, from_status, to_status, at, trace_id) VALUES ($1, $2, $3, $4, $5)`,
        [p.id, t.from, t.to, t.at, traceId],
      );
    }
  }
}
