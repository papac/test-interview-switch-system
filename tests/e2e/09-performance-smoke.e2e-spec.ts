/**
 * Vérification jury n°9 (fumée) : le banc de charge est reproductible et tient le volume actuel (20 paiements/s).
 * Les mesures complètes se lancent avec `make bench` (docs/performance.md).
 */
import { runBench } from '../../tools/bench/run';
import { freshCycle } from '../support/cycle';

describe('09 — performance (fumée)', () => {
  afterAll(freshCycle);

  // Les seuils portent sur ce qui est stable d'une machine à l'autre (erreurs, débit, médiane). Le p99 dépend de la
  // variance de Blnk et de la charge de l'hôte : il est mesuré et publié dans docs/performance.md, pas asserté ici.
  it('sustains 20 signed payments per second for 15 s without error, with a median under 200 ms', async () => {
    const r = await runBench({ scenario: 'steady', rate: 20, durationSec: 15, save: false });
    expect(r.requests).toBe(300);
    expect(r.errors).toBe(0);
    expect(r.throughput).toBeGreaterThanOrEqual(19);
    expect(r.latency.p50).toBeLessThan(200);
  });
});
