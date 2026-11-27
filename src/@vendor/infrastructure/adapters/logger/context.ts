import { AsyncLocalStorage } from 'node:async_hooks';

/** Champs de corrélation ajoutés à chaque ligne de log (design §11). */
export type LogFields = {
  trace_id: string;
  span_id: string;
  traceparent: string;
  payment_ref: string;
  participant: string;
  cycle: string;
};

const storage = new AsyncLocalStorage<Partial<LogFields>>();

export function runWithContext<T>(ctx: Partial<LogFields>, fn: () => T): T {
  const parent = storage.getStore() ?? {};
  return storage.run({ ...parent, ...ctx }, fn);
}

/** Enrichit le contexte courant (ex. : la référence du paiement dès qu'elle est connue). */
export function setLogField<K extends keyof LogFields>(
  key: K,
  value: LogFields[K],
): void {
  const store = storage.getStore();
  if (store) store[key] = value;
}

export function currentContext(): Partial<LogFields> {
  return { ...(storage.getStore() ?? {}) };
}
