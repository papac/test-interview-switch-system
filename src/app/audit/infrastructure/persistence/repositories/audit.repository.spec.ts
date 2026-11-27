import { DataSource } from 'typeorm';
import { runWithContext } from '@vendor/infrastructure/adapters/logger/context';
import { TypeOrmAuditRepository } from './audit.repository';

describe('TypeOrmAuditRepository', () => {
  it('writes the entry with the current trace id, outside any business transaction', async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const ds = {
      query: async (sql: string, params: unknown[]) =>
        void calls.push({ sql, params }),
    } as unknown as DataSource;
    const recorder = new TypeOrmAuditRepository(ds);

    await runWithContext({ trace_id: 'trace-42' }, () =>
      recorder.record({
        actorType: 'operator',
        actorId: 'u1',
        action: 'cycles.close',
        outcome: 'DENIED',
        reason: 'requires ops-settlement',
      }),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]!.sql).toMatch(/INSERT INTO audit_log/);
    expect(calls[0]!.params).toEqual([
      'operator',
      'u1',
      'cycles.close',
      null,
      'DENIED',
      'requires ops-settlement',
      'trace-42',
    ]);
  });
});
