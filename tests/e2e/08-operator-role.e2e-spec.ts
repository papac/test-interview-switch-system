/**
 * Vérification jury n°8 : un opérateur du back-office sans le bon rôle tente une action réservée →
 * refus, et la tentative est tracée.
 */
import { closeDb, query } from '../support/db';
import { OperatorClient } from '../support/operator-client';

describe('08 — opérateur sans le bon rôle', () => {
  afterAll(closeDb);

  it('refuses a cycle close by an ops-viewer and records the attempt in the audit log', async () => {
    const viewer = await OperatorClient.as('op-viewer');
    const res = await viewer.post('/v1/admin/cycles/close');

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(res.headers.get('content-type')).toContain(
      'application/problem+json',
    );

    const rows = await query(
      `SELECT actor_type, actor_id, action, outcome, reason, trace_id FROM audit_log
       WHERE actor_id = $1 AND action = 'cycles.close' ORDER BY id DESC LIMIT 1`,
      [viewer.userId],
    );
    expect(rows[0]).toMatchObject({
      actor_type: 'operator',
      action: 'cycles.close',
      outcome: 'DENIED',
    });
    expect(rows[0].trace_id).toMatch(/^[0-9a-f]{32}$/);

    const auditor = await OperatorClient.as('op-auditor');
    const audit = await auditor.get('/v1/admin/audit?outcome=DENIED&limit=50');
    expect(audit.status).toBe(200);
    expect(audit.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actorId: viewer.userId,
          action: 'cycles.close',
        }),
      ]),
    );
  });

  it('refuses the audit log to an operator without the auditor role', async () => {
    const viewer = await OperatorClient.as('op-viewer');
    expect((await viewer.get('/v1/admin/audit')).status).toBe(403);
  });
});
