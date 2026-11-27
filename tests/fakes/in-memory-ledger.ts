import { randomUUID } from 'node:crypto';
import {
  LedgerPort,
  LedgerTransfer,
  LedgerUnavailableError,
  TransferOutcome,
} from '@vendor/domain/ports';

/**
 * Ledger en mémoire qui suit les mêmes règles que Blnk : refuse un débit qui
 * rendrait le solde négatif (sauf `allowOverdraft`), refuse une référence déjà
 * utilisée (DUPLICATE), et crée à la volée les comptes "@x".
 */
export class InMemoryLedger implements LedgerPort {
  readonly balances = new Map<string, bigint>();
  readonly transfers: LedgerTransfer[] = [];
  private readonly references = new Set<string>();
  unavailable = false;

  async ensureLedger(name: string): Promise<string> {
    return `ldg-${name}`;
  }

  async createBalance(): Promise<string> {
    const id = `bln-${randomUUID()}`;
    this.balances.set(id, 0n);
    return id;
  }

  async transfer(t: LedgerTransfer): Promise<TransferOutcome> {
    if (this.unavailable)
      throw new LedgerUnavailableError('ledger down (fake)');
    if (this.references.has(t.reference)) return { kind: 'DUPLICATE' };
    const source = this.balances.get(t.source) ?? 0n;
    if (!t.allowOverdraft && source - t.amount < 0n)
      return { kind: 'INSUFFICIENT_FUNDS' };
    this.balances.set(t.source, source - t.amount);
    this.balances.set(
      t.destination,
      (this.balances.get(t.destination) ?? 0n) + t.amount,
    );
    this.references.add(t.reference);
    this.transfers.push(t);
    return { kind: 'APPLIED', ledgerTxnId: `txn-${randomUUID()}` };
  }

  async getBalance(id: string): Promise<bigint> {
    if (this.unavailable)
      throw new LedgerUnavailableError('ledger down (fake)');
    return this.balances.get(id) ?? 0n;
  }

  async getBalanceAt(id: string): Promise<bigint> {
    return this.getBalance(id);
  }

  references_(): string[] {
    return this.transfers.map((t) => t.reference);
  }
}
