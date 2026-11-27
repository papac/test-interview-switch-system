/**
 * Empêche deux clôtures en même temps, quel que soit le processus qui les lance
 * (opérateur via l'API, ou switch-cycles). Si une clôture est déjà en cours, on
 * refuse tout de suite (409 CYCLE_CLOSED) au lieu d'attendre.
 */
export interface CloseLock {
  withCloseLock<T>(fn: () => Promise<T>): Promise<T>;
}

export const CLOSE_LOCK = Symbol('CLOSE_LOCK');

export const NO_CLOSE_LOCK: CloseLock = { withCloseLock: (fn) => fn() };
