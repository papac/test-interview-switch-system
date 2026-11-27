/**
 * Sérialise, dans la transaction courante, les écritures ledger qui touchent les mêmes participants.
 * Mesuré (docs/performance.md) : quand deux transactions se disputent un solde, Blnk attend son propre verrou
 * avec un délai de reprise (~1 s) ; faire la queue avant Blnk ramène chaque écriture à son coût réel (~6 ms).
 * Blnk reste seul juge de la limite : ce verrou ne lit aucun solde.
 */
export interface PositionLock {
  /** Exécute `fn` (l'écriture ledger seule) en exclusion mutuelle sur ces participants, puis libère aussitôt. */
  withLock<T>(participantIds: string[], fn: () => Promise<T>): Promise<T>;
}

export const POSITION_LOCK = Symbol('POSITION_LOCK');

export const NO_POSITION_LOCK: PositionLock = { withLock: (_ids, fn) => fn() };
