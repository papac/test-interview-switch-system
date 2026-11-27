/**
 * Exécute `fn` dans une transaction de base de données.
 * La transaction courante est portée par le contexte asynchrone : les repositories l'utilisent
 * sans qu'on la passe en paramètre, et un appel imbriqué rejoint la transaction existante.
 */
export interface TransactionRunner {
  run<T>(fn: () => Promise<T>): Promise<T>;
}

export const TRANSACTION_RUNNER = Symbol('TRANSACTION_RUNNER');
