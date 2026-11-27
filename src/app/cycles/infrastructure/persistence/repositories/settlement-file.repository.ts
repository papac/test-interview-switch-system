import { DataSource } from 'typeorm';
import { newId } from '@vendor/domain';
import { currentManager } from '@vendor/infrastructure/database/typeorm-transaction-runner';
import {
  SettlementFileStore,
  SettlementFormat,
} from '../../../core/application/ports/settlement-file-store.port';

export class TypeOrmSettlementFileRepository implements SettlementFileStore {
  constructor(private readonly ds: DataSource) {}

  async save(
    cycleId: string,
    format: SettlementFormat,
    content: string,
    sha256: string,
  ): Promise<void> {
    await currentManager(this.ds).query(
      `INSERT INTO settlement_files (id, cycle_id, format, content, sha256) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT ON CONSTRAINT settlement_files_cycle_format DO NOTHING`,
      [newId(), cycleId, format, content, sha256],
    );
  }

  async find(
    cycleId: string,
    format: SettlementFormat,
  ): Promise<{ content: string; sha256: string } | null> {
    const rows = await currentManager(this.ds).query(
      `SELECT content, sha256 FROM settlement_files WHERE cycle_id = $1 AND format = $2`,
      [cycleId, format],
    );
    return rows[0] ?? null;
  }
}
