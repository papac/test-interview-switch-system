/**
 * Review Focus n°1 : Blnk indisponible pendant un paiement → 202 RECEIVED, jamais de double écriture,
 * puis le processus switch-cycles résout le paiement dès que Blnk revient.
 */
import { closeDb, query } from '../support/db';
import { ParticipantClient } from '../support/participant-client';
import { compose, waitForHealthy, waitUntil } from '../support/stack';
import { freshCycle } from '../support/cycle';

const BLNK = process.env.BLNK_URL ?? 'http://localhost:15001';

describe('13 — récupération après indisponibilité de Blnk', () => {
  beforeAll(freshCycle);
  afterAll(async () => {
    compose(['start', 'blnk-server']);
    await closeDb();
  });

  it('answers 202 while the ledger is down, then resolves the payment exactly once', async () => {
    const alpha = ParticipantClient.for('alpha-pay');
    await alpha.token();
    compose(['stop', 'blnk-server']);
    const res = await alpha.sendPayment({
      receiver: 'beta-mobile',
      amount: 100,
    });
    expect(res.status).toBe(202);
    expect(res.body.status).toBe('RECEIVED');

    compose(['start', 'blnk-server']);
    await waitForHealthy('blnk-server', `${BLNK}/health`);
    const resolved = await waitUntil(
      async () => {
        const [row] = await query(`SELECT status FROM payments WHERE id = $1`, [
          res.body.id,
        ]);
        return row.status !== 'RECEIVED' ? row.status : undefined;
      },
      60_000,
      1_000,
    );
    expect(resolved).toBe('ACCEPTED');

    const ledger = await fetch(
      `${BLNK}/transactions/reference/pay:${res.body.id}`,
      { headers: { 'x-blnk-key': 'dev-blnk-key-change-me' } },
    );
    expect(ledger.status).toBe(200);
    const events = await query(
      `SELECT type FROM outbox_events WHERE payment_ref = $1 ORDER BY seq`,
      [res.body.reference],
    );
    expect(events.map((e) => e.type)).toEqual([
      'payment.accepted',
      'payment.accepted',
    ]);
  });
});
