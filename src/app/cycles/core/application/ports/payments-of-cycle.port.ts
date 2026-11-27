/**
 * Ce que la clôture doit savoir des paiements d'un cycle. Le module cycles
 * définit cette interface et le module payments la remplit : cycles ne dépend
 * donc jamais de payments.
 */
export interface PaymentsOfCycle {
  /**
   * Termine les paiements encore RECEIVED du cycle (ouvert ou en clôture) et
   * renvoie combien il en reste.
   */
  resolvePending(cycleId: string): Promise<number>;
  /**
   * Position nette de chaque participant, calculée à partir des paiements
   * acceptés (sans les annulés).
   */
  netPositions(cycleId: string): Promise<Map<string, bigint>>;
  markCleared(cycleId: string): Promise<number>;
  markSettled(cycleId: string): Promise<number>;
}

export const PAYMENTS_OF_CYCLE = Symbol('PAYMENTS_OF_CYCLE');
