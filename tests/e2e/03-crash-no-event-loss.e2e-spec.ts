/**
 * Vérification jury n°3 : le service est arrêté brutalement en plein traitement → aucun événement n'est perdu au redémarrage.
 */
import { closeDb, query } from '../support/db';
import { ParticipantClient } from '../support/participant-client';
import {
  API,
  compose,
  http,
  SIM,
  sleep,
  waitForHealthy,
  waitUntil,
} from '../support/stack';

const CODES = ['alpha-pay', 'beta-mobile', 'gamma-bank'];

describe('03 — arrêt brutal sans perte d’événement', () => {
  afterAll(async () => {
    compose(['up', '-d', 'switch-api', 'switch-notifier']);
    await closeDb();
  });

  it('delivers every recorded event after SIGKILL of the API and of the notifier', async () => {
    const clients = CODES.map((c) => ParticipantClient.for(c));
    await Promise.all(clients.map((c) => c.token()));
    // Point de départ propre : l'outbox est vidée avant d'effacer la boîte du simulateur,
    // et la fenêtre observée commence à l'horloge de la base (pas celle de l'hôte).
    await waitUntil(
      async () =>
        (
          await query(
            `SELECT count(*)::int AS n FROM outbox_events WHERE status = 'PENDING'`,
          )
        )[0].n === 0,
      30_000,
      500,
    );
    await http('DELETE', `${SIM}/inbox`);
    const [{ since }] = await query(`SELECT now() AS since`);

    let stop = false;
    let i = 0;
    const inflight: Promise<unknown>[] = [];
    const load = (async () => {
      while (!stop) {
        const from = clients[i % 3]!;
        inflight.push(
          from
            .sendPayment({
              receiver: CODES[(i + 1) % 3]!,
              amount: 5 + (i % 20),
            })
            .catch(() => undefined),
        );
        i++;
        await sleep(50);
      }
    })();

    try {
      await sleep(5_000);
      compose(['kill', '-s', 'SIGKILL', 'switch-api']);
      compose(['up', '-d', 'switch-api']);
      await sleep(3_000);
      compose(['kill', '-s', 'SIGKILL', 'switch-notifier']);
      compose(['up', '-d', 'switch-notifier']);
      await waitForHealthy('switch-api', `${API}/health/ready`);
      await sleep(5_000);
    } finally {
      stop = true;
    }
    await load;
    await Promise.all(inflight);

    await waitUntil(
      async () => {
        const [{ n }] = await query(
          `SELECT count(*)::int AS n FROM payments WHERE created_at >= $1 AND status = 'RECEIVED'`,
          [since],
        );
        return n === 0;
      },
      60_000,
      1_000,
    );

    const expected = await query(
      `SELECT o.id, p.code FROM outbox_events o JOIN participants p ON p.id = o.participant_id WHERE o.created_at >= $1`,
      [since],
    );
    expect(expected.length).toBeGreaterThan(100);
    await waitUntil(
      async () => {
        for (const code of CODES) {
          const inbox = new Set<string>(
            (await http('GET', `${SIM}/inbox/${code}`)).body.eventIds,
          );
          if (expected.some((e) => e.code === code && !inbox.has(e.id)))
            return false;
        }
        return true;
      },
      60_000,
      1_000,
    );
    const [{ dead }] = await query(
      `SELECT count(*)::int AS dead FROM outbox_events WHERE created_at >= $1 AND status = 'DEAD'`,
      [since],
    );
    expect(dead).toBe(0);
  });
});
