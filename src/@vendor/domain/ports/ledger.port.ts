/**
 * Port vers le ledger (Blnk). Vocabulaire comptable neutre : soldes et transferts.
 * `source` / `destination` : identifiant de solde ou indicateur interne ("@limits").
 */
export interface LedgerTransfer {
  reference: string;
  amount: bigint;
  source: string;
  destination: string;
  allowOverdraft: boolean;
  metadata: Record<string, string>;
}

export type TransferOutcome =
  | { kind: 'APPLIED'; ledgerTxnId: string }
  | { kind: 'INSUFFICIENT_FUNDS' }
  | { kind: 'DUPLICATE' };

/** Le ledger n'a pas répondu de façon exploitable (timeout, 5xx, réseau) : l'issue est inconnue. */
export class LedgerUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'LedgerUnavailableError';
  }
}

export interface LedgerPort {
  ensureLedger(name: string): Promise<string>;
  createBalance(
    ledgerId: string,
    metadata: Record<string, string>,
  ): Promise<string>;
  transfer(t: LedgerTransfer): Promise<TransferOutcome>;
  getBalance(balanceId: string): Promise<bigint>;
  getBalanceAt(balanceId: string, at: Date): Promise<bigint>;
}

export const LEDGER = Symbol('LEDGER');
