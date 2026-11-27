/**
 * Exclusion mutuelle des clôtures, tous processus confondus (API : clôture opérateur ; switch-cycles : cron et
 * reprise au démarrage). Une clôture déjà en cours → refus immédiat (409 CYCLE_CLOSED), jamais d'attente.
 */
export interface CloseLock {
  withCloseLock<T>(fn: () => Promise<T>): Promise<T>;
}

export const CLOSE_LOCK = Symbol('CLOSE_LOCK');

export const NO_CLOSE_LOCK: CloseLock = { withCloseLock: (fn) => fn() };
