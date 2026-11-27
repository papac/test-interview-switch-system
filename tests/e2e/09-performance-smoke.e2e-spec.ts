/**
 * Vérification jury n°9 (fumée) : le banc de charge est reproductible et tient le volume actuel (20 paiements/s).
 * Les mesures complètes se lancent avec `make bench` (docs/performance.md).
 */
import { runBench } from '../../tools/bench/run';
import { freshCycle } from '../support/cycle';

describe('09 — performance (fumée)', () => {
  afterAll(freshCycle);

  // Les seuils portent sur ce qui est stable d'une machine à l'autre : toutes les requêtes émises au rythme demandé
  // aboutissent, sans erreur, avec une médiane basse. Le p99 (et le débit « complétées / durée totale », qui inclut
  // l'attente des dernières réponses) dépend de la variance de Blnk et de l'hôte : publiés dans docs/performance.md.
  it('sustains 20 signed payments per second for 15 s without error, with a median under 200 ms', async () => {
    const r = await runBench({
      scenario: 'steady',
      rate: 20,
      durationSec: 15,
      save: false,
    });
    expect(r.requests).toBe(300);
    expect(r.errors).toBe(0);
    expect(r.latency.p50).toBeLessThan(200);
  });
});
