import { DataSource } from 'typeorm';
import { Cycle } from '@app/cycles/core/domain/entities/cycle.entity';
import { PostgresCycleGate } from '@app/cycles/infrastructure/persistence/postgres-cycle-gate';
import { TypeOrmCycleRepository } from '@app/cycles/infrastructure/persistence/repositories/cycle.repository';
import { TypeOrmTransactionRunner } from '@vendor/infrastructure/database/typeorm-transaction-runner';
import { DomainError } from '@vendor/domain';
import { appDataSource, freshSchema } from '../support/test-db';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('PostgresCycleGate', () => {
  let ds: DataSource;
  let gate: PostgresCycleGate;
  let repo: TypeOrmCycleRepository;

  beforeAll(async () => {
    await freshSchema();
    ds = await appDataSource();
    repo = new TypeOrmCycleRepository(ds);
    gate = new PostgresCycleGate(ds, new TypeOrmTransactionRunner(ds));
  });
  afterAll(async () => ds?.destroy());

  it('makes the exclusive lock wait for in-flight shared holders', async () => {
    const c = Cycle.create('018f0000-0000-7000-8000-0000000000a1', 1);
    c.open(new Date());
    await repo.save(c);

    const events: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));

    const shared = gate.withCycle('OPEN', ['OPEN'], async (cycle) => {
      events.push(`shared:start:${cycle.seq}`);
      await held;
      events.push('shared:end');
    });
    await sleep(100);
    const exclusive = gate.withExclusiveCycle(c.id, async () => {
      events.push('exclusive');
    });
    await sleep(200);
    expect(events).toEqual(['shared:start:1']);
    release();
    await Promise.all([shared, exclusive]);
    expect(events).toEqual(['shared:start:1', 'shared:end', 'exclusive']);
  });

  it('refuses a cycle whose status is not allowed', async () => {
    const c = Cycle.create('018f0000-0000-7000-8000-0000000000a2', 2);
    await repo.save(c);
    await expect(
      gate.withCycle(c.id, ['OPEN'], async () => 'never'),
    ).rejects.toMatchObject({ code: 'CYCLE_CLOSED' });
    await expect(
      gate.withCycle(c.id, ['OPEN'], async () => 'never'),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it('follows the switch: a waiter on the OPEN cycle ends up on the new open cycle', async () => {
    const open = (await repo.findOpen())!;
    const next = (await repo.findById('018f0000-0000-7000-8000-0000000000a2'))!;
    let seen = 0;
    const switching = gate.withExclusiveCycle(open.id, async (cycle) => {
      cycle.startClosing(new Date());
      await repo.save(cycle);
      await sleep(150);
      next.open(new Date());
      await repo.save(next);
    });
    await sleep(50);
    await gate.withCycle('OPEN', ['OPEN'], async (cycle) => {
      seen = cycle.seq;
    });
    await switching;
    expect(seen).toBe(2);
  });

  it('does not starve the switch under continuous overlapping payments', async () => {
    const open = (await repo.findOpen())!;
    let stop = false;
    const holders = Array.from({ length: 6 }, async () => {
      while (!stop) {
        await gate
          .withCycle('OPEN', ['OPEN'], async () => sleep(40))
          .catch(() => undefined);
      }
    });
    await sleep(200);
    const started = Date.now();
    await gate.withExclusiveCycle(open.id, async () => undefined);
    const waited = Date.now() - started;
    stop = true;
    await Promise.all(holders);
    expect(waited).toBeLessThan(1_000);
  });
});
