/**
 * Contrôle n°7 du jury : un participant essaie de consulter ou d'annuler le
 * paiement d'un autre → refus.
 */
import { closeDb, query } from '../support/db';
import { ParticipantClient } from '../support/participant-client';
import { freshCycle } from '../support/cycle';

describe('07 — accès au paiement d’un autre participant', () => {
  beforeAll(freshCycle);
  afterAll(closeDb);

  it('lets only the parties read, only the sender cancel, and audits the refusals', async () => {
    const alpha = ParticipantClient.for('alpha-pay');
    const beta = ParticipantClient.for('beta-mobile');
    const gamma = ParticipantClient.for('gamma-bank');
    const paid = await alpha.sendPayment({
      receiver: 'beta-mobile',
      amount: 100,
    });
    expect(paid.status).toBe(201);
    const id = paid.body.id;

    const gammaRead = await gamma.getPayment(id);
    const gammaCancel = await gamma.cancel(id);
    expect([gammaRead.status, gammaCancel.status]).toEqual([403, 403]);
    expect(gammaRead.body.code).toBe('FORBIDDEN');

    expect((await beta.getPayment(id)).status).toBe(200);
    expect((await beta.cancel(id)).status).toBe(403);

    const audit = await query(
      `SELECT actor_id, action FROM audit_log WHERE resource = $1 AND outcome = 'DENIED' ORDER BY id`,
      [paid.body.reference],
    );
    expect(audit).toEqual([
      { actor_id: 'gamma-bank', action: 'payments.read' },
      { actor_id: 'gamma-bank', action: 'payments.cancel' },
      { actor_id: 'beta-mobile', action: 'payments.cancel' },
    ]);

    const cancelled = await alpha.cancel(id);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('CANCELLED');
  });
});
