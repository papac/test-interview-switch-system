/**
 * Test exploratoire : vérifie directement sur Blnk, sans le switch, que
 * l'approche choisie tient. Blnk doit refuser tout de suite (skip_queue) un
 * débit qui rendrait un solde négatif, même avec 200 requêtes simultanées sur
 * le même solde.
 * Réponses constatées avec Blnk 0.15.6 (elles ont servi à écrire l'adaptateur)
 * :
 *   - succès                  : 201, status "APPLIED"
 *   - fonds insuffisants      : 400, error_detail.code = "TXN_INSUFFICIENT_FUNDS"
 *   - référence déjà utilisée : 409, error_detail.code = "TXN_DUPLICATE_REFERENCE"
 *   - `description` est obligatoire.
 */
import { randomUUID } from 'node:crypto';

const BLNK = process.env.BLNK_URL ?? 'http://localhost:15001';
const KEY = process.env.BLNK_API_KEY ?? 'dev-blnk-key-change-me';

async function blnk(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: any }> {
  const res = await fetch(`${BLNK}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-blnk-key': KEY },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

async function newBalance(ledgerId: string): Promise<string> {
  const r = await blnk('POST', '/balances', {
    ledger_id: ledgerId,
    currency: 'XOF',
    meta_data: { spike: 'true' },
  });
  return r.body.balance_id;
}

async function balanceOf(id: string): Promise<bigint> {
  const r = await blnk('GET', `/balances/${id}`);
  return BigInt(r.body.balance);
}

function transfer(
  reference: string,
  amount: number,
  source: string,
  destination: string,
  allowOverdraft: boolean,
) {
  return blnk('POST', '/transactions', {
    precise_amount: amount,
    precision: 1,
    currency: 'XOF',
    reference,
    source,
    destination,
    allow_overdraft: allowOverdraft,
    skip_queue: true,
    description: 'spike',
  });
}

describe('Blnk — concurrence et doublons (spike approche A)', () => {
  let ledgerId: string;
  const run = randomUUID().slice(0, 8);

  beforeAll(async () => {
    const r = await blnk('POST', '/ledgers', {
      name: `spike-${run}`,
      meta_data: { name: `spike-${run}` },
    });
    ledgerId = r.body.ledger_id;
  });

  it('never lets 200 concurrent skip_queue debits exceed the funded amount', async () => {
    const a = await newBalance(ledgerId);
    const b = await newBalance(ledgerId);
    const fund = await transfer(
      `spike-fund-${run}`,
      10_000,
      `@spike-limits-${run}`,
      a,
      true,
    );
    expect(fund.status).toBe(201);

    const results = await Promise.all(
      Array.from({ length: 200 }, (_, i) =>
        transfer(`spike-${run}-${i}`, 1_000, a, b, false),
      ),
    );
    const applied = results.filter((r) => r.status === 201);
    const rejected = results.filter((r) => r.status !== 201);
    const rejectionCodes = new Set(
      rejected.map((r) => r.body?.error_detail?.code),
    );

    expect(applied).toHaveLength(10);
    expect(rejected).toHaveLength(190);
    expect([...rejectionCodes]).toEqual(['TXN_INSUFFICIENT_FUNDS']);
    expect(await balanceOf(a)).toBe(0n);
    expect(await balanceOf(b)).toBe(10_000n);
  });

  it('treats a re-posted reference as duplicate without moving money twice', async () => {
    const a = await newBalance(ledgerId);
    const b = await newBalance(ledgerId);
    await transfer(
      `spike-fund2-${run}`,
      5_000,
      `@spike-limits-${run}`,
      a,
      true,
    );

    const ref = `spike-dup-${run}`;
    const first = await transfer(ref, 1_000, a, b, false);
    const second = await transfer(ref, 1_000, a, b, false);

    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    expect(second.body.error_detail.code).toBe('TXN_DUPLICATE_REFERENCE');
    expect(await balanceOf(b)).toBe(1_000n);
    expect(await balanceOf(a)).toBe(4_000n);
  });
});
