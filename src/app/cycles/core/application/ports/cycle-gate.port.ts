import { Cycle, CycleStatus } from '../../domain/entities/cycle.entity';

/**
 * Verrou de cycle (design §8.1, §8.3). Les paiements et annulations tiennent un verrou partagé sur la ligne
 * du cycle pendant leur écriture ; la bascule de clôture prend un verrou exclusif et attend leur fin.
 * Aucun paiement ne peut donc être écrit dans un cycle après sa bascule.
 */
export interface CycleGate {
  withCycle<T>(
    cycleId: string | 'OPEN',
    allowed: CycleStatus[],
    fn: (cycle: Cycle) => Promise<T>,
  ): Promise<T>;
  withExclusiveCycle<T>(
    cycleId: string,
    fn: (cycle: Cycle) => Promise<T>,
  ): Promise<T>;
}

export const CYCLE_GATE = Symbol('CYCLE_GATE');
