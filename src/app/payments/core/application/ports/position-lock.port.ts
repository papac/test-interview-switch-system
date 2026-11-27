/**
 * Fait passer une par une les écritures Blnk qui touchent les mêmes
 * participants. Mesuré (docs/performance.md) : quand deux écritures visent le
 * même solde, Blnk fait attendre la seconde environ 1 s. En faisant la queue
 * avant Blnk, chaque écriture ne coûte que son vrai temps (~6 ms). Ce verrou ne
 * lit aucun solde : c'est toujours Blnk qui décide de la limite.
 */
export interface PositionLock {
  /**
   * Exécute `fn` (l'écriture Blnk seule) en tenant le verrou de ces
   * participants, puis le libère aussitôt.
   */
  withLock<T>(participantIds: string[], fn: () => Promise<T>): Promise<T>;
}

export const POSITION_LOCK = Symbol('POSITION_LOCK');

export const NO_POSITION_LOCK: PositionLock = { withLock: (_ids, fn) => fn() };
