/**
 * Exécute `fn` dans une transaction de base de données. La transaction en cours
 * suit l'appel automatiquement : les repositories l'utilisent sans la recevoir
 * en paramètre, et un appel imbriqué réutilise la même transaction.
 */
export interface TransactionRunner {
  run<T>(fn: () => Promise<T>): Promise<T>;
}

export const TRANSACTION_RUNNER = Symbol('TRANSACTION_RUNNER');
