import { Cycle, CycleStatus } from '../../domain/entities/cycle.entity';

/**
 * Verrou sur le cycle. Les paiements et les annulations prennent un verrou
 * partagé sur la ligne du cycle pendant leur écriture. La bascule de clôture
 * prend un verrou exclusif et attend qu'ils aient fini. Ainsi, aucun paiement
 * ne peut entrer dans un cycle après sa bascule.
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
