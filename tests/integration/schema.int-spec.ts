import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  currentManager,
  TypeOrmTransactionRunner,
} from '@vendor/infrastructure/database/typeorm-transaction-runner';
import { appDataSource, freshSchema } from '../support/test-db';

async function insertParticipant(
  ds: DataSource,
  code: string,
): Promise<string> {
  const id = randomUUID();
  await ds.query(
    `INSERT INTO participants (id, code, name, type, keycloak_client_id, status, webhook_url, jwks_url, exposure_limit)
     VALUES ($1, $2, $2, 'FINTECH', $2, 'ACTIVE', 'http://x', 'http://x', 1000000)`,
    [id, code],
  );
  return id;
}

async function insertCycle(
  ds: DataSource,
  seq: number,
  status: string,
): Promise<string> {
  const id = randomUUID();
  await ds.query(`INSERT INTO cycles (id, seq, status) VALUES ($1, $2, $3)`, [
    id,
    seq,
    status,
  ]);
  return id;
}

describe('schéma Postgres', () => {
  let ds: DataSource;

  beforeAll(async () => {
    await freshSchema();
    ds = await appDataSource();
  });
  afterAll(async () => ds?.destroy());

  it('allows at most one OPEN cycle', async () => {
    await insertCycle(ds, 1, 'OPEN');
    await expect(insertCycle(ds, 2, 'OPEN')).rejects.toThrow(/cycles_one_open/);
  });

  it('rejects two payments with the same sender and idempotency key', async () => {
    const sender = await insertParticipant(ds, 'p-idem-a');
    const receiver = await insertParticipant(ds, 'p-idem-b');
    const cycle = (
      await ds.query(`SELECT id FROM cycles WHERE status = 'OPEN'`)
    )[0].id;
    const insert = (ref: string) =>
      ds.query(
        `INSERT INTO payments (id, reference, sender_id, receiver_id, receiver_code, amount, currency, type, status,
                               cycle_id, idempotency_key, request_hash)
         VALUES ($1, $2, $3, $4, 'p-idem-b', 1000, 'XOF', 'TRANSFER', 'RECEIVED', $5, 'key-1', 'h')`,
        [randomUUID(), ref, sender, receiver, cycle],
      );
    await insert('PAY-1');
    await expect(insert('PAY-2')).rejects.toThrow(
      /payments_sender_idempotency/,
    );
  });

  it('forbids the application role to rewrite the audit log', async () => {
    await ds.query(
      `INSERT INTO audit_log (actor_type, actor_id, action, outcome) VALUES ('operator', 'u1', 'cycles.close', 'DENIED')`,
    );
    await expect(
      ds.query(`UPDATE audit_log SET outcome = 'ALLOWED'`),
    ).rejects.toThrow(/permission denied/);
    await expect(ds.query(`DELETE FROM audit_log`)).rejects.toThrow(
      /permission denied/,
    );
  });

  it('runs nested units of work in one transaction and rolls everything back on failure', async () => {
    const runner = new TypeOrmTransactionRunner(ds);
    await expect(
      runner.run(async () => {
        await currentManager(ds).query(
          `INSERT INTO cycles (id, seq, status) VALUES ($1, 100, 'PENDING')`,
          [randomUUID()],
        );
        await runner.run(async () => {
          await currentManager(ds).query(
            `INSERT INTO cycles (id, seq, status) VALUES ($1, 101, 'CLOSED')`,
            [randomUUID()],
          );
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const rows = await ds.query(
      `SELECT seq FROM cycles WHERE seq IN (100, 101)`,
    );
    expect(rows).toEqual([]);
  });
});
