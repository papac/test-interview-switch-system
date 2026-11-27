/** Journalisation structurée vue du cœur applicatif (l'adaptateur écrit en JSON via pino). */
export interface LoggerPort {
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  /** Ajoute des champs de corrélation au contexte courant (ex. : la référence du paiement). */
  bindContext(fields: {
    payment_ref?: string;
    cycle?: string;
    participant?: string;
  }): void;
}

export const LOGGER = Symbol('LOGGER');
