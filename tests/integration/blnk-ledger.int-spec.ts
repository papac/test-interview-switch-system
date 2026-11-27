import { randomUUID } from 'node:crypto';
import { LedgerUnavailableError } from '@vendor/domain/ports';
import { BlnkLedgerAdapter } from '@vendor/infrastructure/adapters/ledger/blnk-ledger.adapter';

const BLNK_URL = process.env.BLNK_URL ?? 'http://localhost:15001';
const BLNK_KEY = process.env.BLNK_API_KEY ?? 'dev-blnk-key-change-me';

describe('BlnkLedgerAdapter', () => {
  const ledger = new BlnkLedgerAdapter({ baseUrl: BLNK_URL, apiKey: BLNK_KEY });
  const run = randomUUID().slice(0, 8);
  let ledgerId: string;

  beforeAll(async () => {
    ledgerId = await ledger.ensureLedger(`it-${run}`);
  });

  async function fundedBalance(amount: bigint): Promise<string> {
    const id = await ledger.createBalance(ledgerId, { test: run });
    await ledger.transfer({
      reference: `fund-${randomUUID()}`,
      amount,
      source: `@it-limits-${run}`,
      destination: id,
      allowOverdraft: true,
      metadata: {},
    });
    return id;
  }

  it('returns the same ledger id for the same name', async () => {
    expect(await ledger.ensureLedger(`it-${run}`)).toBe(ledgerId);
  });

  it('applies a transfer and reflects it in balances', async () => {
    const a = await fundedBalance(5_000n);
    const b = await ledger.createBalance(ledgerId, { test: run });
    const out = await ledger.transfer({
      reference: `t-${randomUUID()}`,
      amount: 1_200n,
      source: a,
      destination: b,
      allowOverdraft: false,
      metadata: { paymentId: 'p1' },
    });
    expect(out.kind).toBe('APPLIED');
    expect(await ledger.getBalance(a)).toBe(3_800n);
    expect(await ledger.getBalance(b)).toBe(1_200n);
  });

  it('reports insufficient funds without moving money', async () => {
    const a = await fundedBalance(500n);
    const b = await ledger.createBalance(ledgerId, { test: run });
    const out = await ledger.transfer({
      reference: `t-${randomUUID()}`,
      amount: 501n,
      source: a,
      destination: b,
      allowOverdraft: false,
      metadata: {},
    });
    expect(out).toEqual({ kind: 'INSUFFICIENT_FUNDS' });
    expect(await ledger.getBalance(a)).toBe(500n);
  });

  it('reports a re-posted reference as DUPLICATE and keeps balances unchanged', async () => {
    const a = await fundedBalance(5_000n);
    const b = await ledger.createBalance(ledgerId, { test: run });
    const t = {
      reference: `dup-${randomUUID()}`,
      amount: 1_000n,
      source: a,
      destination: b,
      allowOverdraft: false,
      metadata: {},
    };
    expect((await ledger.transfer(t)).kind).toBe('APPLIED');
    expect(await ledger.transfer(t)).toEqual({ kind: 'DUPLICATE' });
    expect(await ledger.getBalance(b)).toBe(1_000n);
  });

  it('reads a balance as it was at a point in time', async () => {
    const a = await fundedBalance(5_000n);
    const b = await ledger.createBalance(ledgerId, { test: run });
    await new Promise((r) => setTimeout(r, 1100));
    const before = new Date();
    await new Promise((r) => setTimeout(r, 1100));
    await ledger.transfer({
      reference: `t-${randomUUID()}`,
      amount: 700n,
      source: a,
      destination: b,
      allowOverdraft: false,
      metadata: {},
    });
    expect(await ledger.getBalanceAt(a, before)).toBe(5_000n);
    expect(await ledger.getBalance(a)).toBe(4_300n);
  });

  it('throws LedgerUnavailableError when Blnk cannot be reached', async () => {
    const down = new BlnkLedgerAdapter({
      baseUrl: 'http://127.0.0.1:1',
      apiKey: BLNK_KEY,
      timeoutMs: 500,
    });
    await expect(down.getBalance('bln_x')).rejects.toBeInstanceOf(
      LedgerUnavailableError,
    );
    await expect(
      down.transfer({
        reference: 'r',
        amount: 1n,
        source: 'a',
        destination: 'b',
        allowOverdraft: false,
        metadata: {},
      }),
    ).rejects.toBeInstanceOf(LedgerUnavailableError);
  });
});
