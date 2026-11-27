const BLNK = process.env.BLNK_URL ?? 'http://localhost:15001';
const KEY = process.env.BLNK_API_KEY ?? 'dev-blnk-key-change-me';

/**
 * Lit directement dans Blnk pour vérifier les résultats des tests de bout en
 * bout.
 */
export async function blnkBalance(balanceId: string): Promise<bigint> {
  const res = await fetch(`${BLNK}/balances/${balanceId}`, {
    headers: { 'x-blnk-key': KEY },
  });
  return BigInt(((await res.json()) as { balance: number | string }).balance);
}

export async function blnkBalanceAt(
  balanceId: string,
  at: Date,
): Promise<bigint> {
  const res = await fetch(
    `${BLNK}/balances/${balanceId}/at?timestamp=${encodeURIComponent(at.toISOString())}`,
    { headers: { 'x-blnk-key': KEY } },
  );
  return BigInt(
    ((await res.json()) as { balance: { balance: number | string } }).balance
      .balance,
  );
}
