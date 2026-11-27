import { Cycle } from '../../domain/entities/cycle.entity';

/** Correspondance cycle × participant → solde de cycle Blnk. `grantedLimit` est un paramètre, pas un solde. */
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
  /** `lock: 'update'` sérialise les modifications concurrentes de la ligne (ajustements de limite). */
  balanceOf(
    cycleId: string,
    participantId: string,
    lock?: 'update',
  ): Promise<CycleBalance | null>;
  saveBalance(b: CycleBalance): Promise<void>;
}

export const CYCLE_REPOSITORY = Symbol('CYCLE_REPOSITORY');
