import { DataSource } from 'typeorm';
import { PostgresCloseLock } from '@app/cycles/infrastructure/persistence/postgres-close-lock';
import { appDataSource, freshSchema } from '../support/test-db';

describe('PostgresCloseLock', () => {
  let ds: DataSource;
  beforeAll(async () => {
    await freshSchema();
    ds = await appDataSource();
  });
  afterAll(async () => ds?.destroy());

  it('lets only one close run at a time, across connections, and releases the lock afterwards', async () => {
    const a = new PostgresCloseLock(ds);
    const b = new PostgresCloseLock(ds);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const first = a.withCloseLock(() => held.then(() => 'first'));
    await new Promise((r) => setTimeout(r, 100));
    await expect(b.withCloseLock(async () => 'second')).rejects.toMatchObject({
      code: 'CYCLE_CLOSED',
    });
    release();
    expect(await first).toBe('first');
    expect(await b.withCloseLock(async () => 'again')).toBe('again');
  });
});
