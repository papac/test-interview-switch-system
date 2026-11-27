/**
 * Vérification jury n°5 : les positions tenues dans Blnk correspondent exactement au fichier de règlement du cycle.
 * Puis les écritures de compensation ramènent chaque position à zéro.
 */
import { closeDb, query } from '../support/db';
import { blnkBalance, blnkBalanceAt } from '../support/ledger';
import { OperatorClient } from '../support/operator-client';
import { ParticipantClient } from '../support/participant-client';
import { freshCycle } from '../support/cycle';

describe('05 — Blnk = fichier de règlement', () => {
  beforeAll(freshCycle);
  afterAll(closeDb);

  it('matches every Blnk cycle balance with the settlement file, then settles to zero', async () => {
    const alpha = ParticipantClient.for('alpha-pay');
    const beta = ParticipantClient.for('beta-mobile');
    const gamma = ParticipantClient.for('gamma-bank');
    expect(
      (await alpha.sendPayment({ receiver: 'beta-mobile', amount: 1200 }))
        .status,
    ).toBe(201);
    expect(
      (await beta.sendPayment({ receiver: 'gamma-bank', amount: 300 })).status,
    ).toBe(201);
    expect(
      (await gamma.sendPayment({ receiver: 'alpha-pay', amount: 50 })).status,
    ).toBe(201);

    const settlement = await OperatorClient.as('op-settlement');
    const closed = await settlement.post('/v1/admin/cycles/close');
    expect(closed.status).toBe(200);
    const closedAt = new Date(closed.body.closedAt);

    const file = await settlement.get(
      `/v1/admin/cycles/${closed.body.id}/settlement-file?format=json`,
    );
    expect(file.status).toBe(200);
    expect(file.headers.get('x-content-sha256')).toMatch(/^[0-9a-f]{64}$/);
    const balances = await query(
      `SELECT p.code, cb.blnk_balance_id FROM cycle_balances cb JOIN participants p ON p.id = cb.participant_id WHERE cb.cycle_id = $1 ORDER BY p.code`,
      [closed.body.id],
    );
    expect(file.body.positions.map((p: any) => p.participant)).toEqual(
      balances.map((b) => b.code),
    );
    for (const b of balances) {
      const inFile = BigInt(
        file.body.positions.find((p: any) => p.participant === b.code).net,
      );
      expect(await blnkBalance(b.blnk_balance_id)).toBe(inFile);
      expect(
        await blnkBalanceAt(
          b.blnk_balance_id,
          new Date(closedAt.getTime() + 1000),
        ),
      ).toBe(inFile);
    }

    const settled = await settlement.post(
      `/v1/admin/cycles/${closed.body.id}/settle`,
    );
    expect(settled.status).toBe(200);
    expect(settled.body.status).toBe('SETTLED');
    for (const b of balances)
      expect(await blnkBalance(b.blnk_balance_id)).toBe(0n);
    const [{ n }] = await query(
      `SELECT count(*)::int AS n FROM payments WHERE cycle_id = $1 AND status NOT IN ('SETTLED', 'CANCELLED', 'REJECTED')`,
      [closed.body.id],
    );
    expect(n).toBe(0);
  });
});
