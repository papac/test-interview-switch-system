import { createHash } from 'node:crypto';

export type NetPosition = { participantCode: string; net: bigint };
type CycleRef = { id: string; seq: number; closedAt: Date };

const direction = (net: bigint) =>
  net < 0n ? 'PAY' : net > 0n ? 'RECEIVE' : 'NONE';

/**
 * Fichier de règlement d'un cycle : ce que chaque participant doit payer (PAY)
 * ou recevoir (RECEIVE). Montants en texte (XOF entiers) et participants triés
 * : pour un même cycle, le contenu, et donc son SHA-256, est toujours le même.
 */
export function buildSettlementFile(
  cycle: CycleRef,
  positions: NetPosition[],
): { json: string; csv: string; sha256: string } {
  const sorted = [...positions].sort((a, b) =>
    a.participantCode.localeCompare(b.participantCode),
  );
  let pay = 0n;
  let receive = 0n;
  for (const p of sorted) {
    if (p.net < 0n) pay -= p.net;
    else receive += p.net;
  }
  const json = JSON.stringify(
    {
      cycle: { id: cycle.id, seq: cycle.seq },
      closedAt: cycle.closedAt.toISOString(),
      currency: 'XOF',
      positions: sorted.map((p) => ({
        participant: p.participantCode,
        net: p.net.toString(),
        direction: direction(p.net),
      })),
      totals: { pay: pay.toString(), receive: receive.toString() },
    },
    null,
    2,
  );
  const csv =
    [
      'participant,net,direction',
      ...sorted.map((p) => `${p.participantCode},${p.net},${direction(p.net)}`),
    ].join('\n') + '\n';
  return { json, csv, sha256: createHash('sha256').update(json).digest('hex') };
}

/**
 * Instruction de règlement en USDC, simulée (flag `settlement.usdc`) :
 * conversion au taux fixé à la clôture.
 */
export function buildUsdcInstruction(
  cycle: Omit<CycleRef, 'closedAt'> & Partial<Pick<CycleRef, 'closedAt'>>,
  positions: NetPosition[],
  rate: number,
): string {
  const micro = (xof: bigint) => {
    const abs = xof < 0n ? -xof : xof;
    const units = (abs * 1_000_000n) / BigInt(rate);
    return `${units / 1_000_000n}.${(units % 1_000_000n).toString().padStart(6, '0')}`;
  };
  const sorted = [...positions]
    .filter((p) => p.net !== 0n)
    .sort((a, b) => a.participantCode.localeCompare(b.participantCode));
  return JSON.stringify(
    {
      cycle: { id: cycle.id, seq: cycle.seq },
      rate,
      simulated: true,
      instructions: sorted.map((p) => ({
        participant: p.participantCode,
        usdc: micro(p.net),
        direction: direction(p.net),
      })),
    },
    null,
    2,
  );
}
