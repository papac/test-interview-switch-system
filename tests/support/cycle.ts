import { OperatorClient } from './operator-client';

/**
 * Remet un état connu : limites à 1 000 000 pour tous, puis clôture du cycle en
 * cours (les positions repartent de zéro dans le nouveau cycle). Ainsi, l'ordre
 * des tests e2e n'a pas d'importance.
 */
export async function freshCycle(): Promise<void> {
  const risk = await OperatorClient.as('op-risk');
  const settlement = await OperatorClient.as('op-settlement');
  for (const code of [
    'alpha-pay',
    'beta-mobile',
    'gamma-bank',
    'delta-wallet',
  ]) {
    const r = await risk.put(`/v1/admin/participants/${code}/limit`, {
      limit: 1_000_000,
    });
    if (r.status !== 200)
      throw new Error(`limit reset failed for ${code}: ${r.status}`);
  }
  const closed = await settlement.post('/v1/admin/cycles/close');
  if (closed.status !== 200)
    throw new Error(
      `cycle close failed: ${closed.status} ${JSON.stringify(closed.body)}`,
    );
}
