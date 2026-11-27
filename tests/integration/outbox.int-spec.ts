import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { TypeOrmOutboxRepository } from '@app/notifications/infrastructure/persistence/repositories/outbox.repository';
import { TypeOrmTransactionRunner } from '@vendor/infrastructure/database/typeorm-transaction-runner';
import { appDataSource, freshSchema } from '../support/test-db';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('outbox Postgres', () => {
  let ds: DataSource;
  let outbox: TypeOrmOutboxRepository;
  let runner: TypeOrmTransactionRunner;
  const alpha = randomUUID();
  const beta = randomUUID();

  beforeAll(async () => {
    await freshSchema();
    ds = await appDataSource();
    runner = new TypeOrmTransactionRunner(ds);
    outbox = new TypeOrmOutboxRepository(ds);
    for (const [id, code] of [
      [alpha, 'alpha-pay'],
      [beta, 'beta-mobile'],
    ]) {
      await ds.query(
        `INSERT INTO participants (id, code, name, type, keycloak_client_id, status, webhook_url, jwks_url, exposure_limit)
         VALUES ($1, $2, $2, 'FINTECH', $2, 'ACTIVE', $3, 'http://x', 1000000)`,
        [id, code, `http://sim/webhooks/${code}`],
      );
    }
  });
  afterAll(async () => ds?.destroy());

  it('assigns consecutive per-participant sequence numbers in commit order', async () => {
    const order: string[] = [];
    const t1 = runner.run(async () => {
      await outbox.enqueue([
        { participantId: alpha, type: 'payment.accepted', payload: { n: 1 } },
      ]);
      await sleep(200);
      order.push('t1');
    });
    await sleep(50);
    const t2 = runner.run(async () => {
      await outbox.enqueue([
        { participantId: alpha, type: 'payment.accepted', payload: { n: 2 } },
      ]);
      order.push('t2');
    });
    await Promise.all([t1, t2]);
    const rows = await ds.query(
      `SELECT seq, payload FROM outbox_events WHERE participant_id = $1 ORDER BY seq`,
      [alpha],
    );
    expect(order).toEqual(['t1', 't2']);
    expect(rows.map((r: any) => [Number(r.seq), r.payload.n])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });

  it('records nothing when the business transaction rolls back', async () => {
    await expect(
      runner.run(async () => {
        await outbox.enqueue([
          { participantId: beta, type: 'payment.rejected', payload: {} },
        ]);
        throw new Error('business failure');
      }),
    ).rejects.toThrow('business failure');
    expect(
      await ds.query(`SELECT 1 FROM outbox_events WHERE participant_id = $1`, [
        beta,
      ]),
    ).toEqual([]);
  });

  it('refuses to enqueue outside a transaction', async () => {
    await expect(
      outbox.enqueue([
        { participantId: beta, type: 'payment.rejected', payload: {} },
      ]),
    ).rejects.toThrow(/transaction/);
  });

  it('never hands the same due event to two concurrent workers (SKIP LOCKED)', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let firstClaim: string[] = [];
    const worker1 = runner.run(async () => {
      firstClaim = (await outbox.claimDue(100)).map((e) => e.id);
      await held;
    });
    await sleep(100);
    const secondClaim = await runner.run(async () =>
      (await outbox.claimDue(100)).map((e) => e.id),
    );
    release();
    await worker1;
    expect(firstClaim.length).toBe(2);
    expect(secondClaim).toEqual([]);
  });

  it('exposes delivered events to the participant feed after a given sequence', async () => {
    const feed = await outbox.listForParticipant(alpha, 1, 10);
    expect(feed.map((e) => e.seq)).toEqual([2]);
    expect(feed[0]).toMatchObject({ type: 'payment.accepted', data: { n: 2 } });
  });
});

describe('outbox replay', () => {
  it('puts a DEAD event back in the queue and ignores other statuses', async () => {
    await freshSchema();
    const ds = await appDataSource();
    const outbox = new TypeOrmOutboxRepository(ds);
    const p = randomUUID();
    await ds.query(
      `INSERT INTO participants (id, code, name, type, keycloak_client_id, status, webhook_url, jwks_url, exposure_limit)
       VALUES ($1, 'p', 'p', 'BANK', 'p', 'ACTIVE', 'http://x', 'http://x', 1)`,
      [p],
    );
    const dead = randomUUID();
    await ds.query(
      `INSERT INTO outbox_events (id, participant_id, seq, type, payload, status, attempts) VALUES ($1, $2, 1, 'cycle.closed', '{}', 'DEAD', 30)`,
      [dead, p],
    );
    expect(await outbox.replay(dead)).toBe(true);
    expect(await outbox.replay(dead)).toBe(false);
    const [row] = await ds.query(
      `SELECT status, attempts FROM outbox_events WHERE id = $1`,
      [dead],
    );
    expect(row).toEqual({ status: 'PENDING', attempts: 0 });
    await ds.destroy();
  });
});
