/** Logs structurés, vus depuis le cœur applicatif (écrits en JSON par pino). */
export interface LoggerPort {
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  /**
   * Ajoute des champs au contexte de log en cours, par exemple la référence du
   * paiement.
   */
  bindContext(fields: {
    payment_ref?: string;
    cycle?: string;
    participant?: string;
  }): void;
}

export const LOGGER = Symbol('LOGGER');
