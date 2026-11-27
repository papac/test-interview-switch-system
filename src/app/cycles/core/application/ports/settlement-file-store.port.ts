export type SettlementFormat = 'JSON' | 'CSV' | 'USDC_INSTRUCTION';

export interface SettlementFileStore {
  /** Idempotent : un fichier déjà émis pour (cycle, format) n'est jamais remplacé. */
  save(
    cycleId: string,
    format: SettlementFormat,
    content: string,
    sha256: string,
  ): Promise<void>;
  find(
    cycleId: string,
    format: SettlementFormat,
  ): Promise<{ content: string; sha256: string } | null>;
}

export const SETTLEMENT_FILE_STORE = Symbol('SETTLEMENT_FILE_STORE');
