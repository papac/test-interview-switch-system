/**
 * Ce dont la clôture a besoin des paiements d'un cycle. Port détenu par cycles, implémenté par payments :
 * cycles ne dépend jamais de payments (la racine de composition câble l'adaptateur).
 */
export interface PaymentsOfCycle {
  /** Résout les paiements encore RECEIVED du cycle (cycle OPEN ou CLOSING) ; renvoie le nombre restant. */
  resolvePending(cycleId: string): Promise<number>;
  /** Positions nettes calculées depuis les paiements acceptés (hors annulés), par participant. */
  netPositions(cycleId: string): Promise<Map<string, bigint>>;
  markCleared(cycleId: string): Promise<number>;
  markSettled(cycleId: string): Promise<number>;
}

export const PAYMENTS_OF_CYCLE = Symbol('PAYMENTS_OF_CYCLE');
