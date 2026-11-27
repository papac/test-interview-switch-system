/**
 * Ce que le switch attend du ledger (Blnk) : des soldes et des transferts.
 * `source` et `destination` sont un identifiant de solde ou un compte interne
 * comme "@limits".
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

/**
 * Le ledger n'a pas donné de réponse claire (timeout, erreur 5xx, réseau) : on
 * ne sait pas si l'écriture a eu lieu.
 */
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
