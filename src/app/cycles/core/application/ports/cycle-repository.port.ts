import { Cycle } from '../../domain/entities/cycle.entity';

/**
 * Lien entre un cycle, un participant et son solde dans Blnk. `grantedLimit`
 * est la limite accordée, pas un solde.
 */
export type CycleBalance = {
  cycleId: string;
  participantId: string;
  participantCode: string;
  blnkBalanceId: string;
  grantedLimit: bigint;
  limitAdjustments: number;
};

export interface CycleRepository {
  findOpen(): Promise<Cycle | null>;
  findClosing(): Promise<Cycle | null>;
  findPending(): Promise<Cycle | null>;
  findById(id: string): Promise<Cycle | null>;
  list(limit: number): Promise<Cycle[]>;
  nextSeq(): Promise<number>;
  save(c: Cycle): Promise<void>;
  balancesOf(cycleId: string): Promise<CycleBalance[]>;
  /**
   * Avec `lock: 'update'`, la ligne est verrouillée pour que deux changements
   * de limite ne se croisent pas.
   */
  balanceOf(
    cycleId: string,
    participantId: string,
    lock?: 'update',
  ): Promise<CycleBalance | null>;
  saveBalance(b: CycleBalance): Promise<void>;
}

export const CYCLE_REPOSITORY = Symbol('CYCLE_REPOSITORY');
