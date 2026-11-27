/**
 * Contrôle n°4 du jury : on clôture un cycle pendant que des paiements arrivent
 * → les positions sont justes et aucun paiement ne se perd entre deux cycles.
 */
import { freshCycle } from '../support/cycle';
import { closeDb, query } from '../support/db';
import { OperatorClient } from '../support/operator-client';
import { ParticipantClient } from '../support/participant-client';
import { sleep, waitUntil } from '../support/stack';

const CODES = ['alpha-pay', 'beta-mobile', 'gamma-bank'];

describe('04 — clôture sous charge', () => {
  beforeAll(freshCycle);
  afterAll(closeDb);

  it('closes a cycle while ~20 payments/s arrive, without losing or double-counting any payment', async () => {
    const clients = CODES.map((c) => ParticipantClient.for(c));
    await Promise.all(clients.map((c) => c.token()));
    const settlement = await OperatorClient.as('op-settlement');

    const sent: Promise<{ status: number; body: any }>[] = [];
    let i = 0;
    const loop = setInterval(() => {
      const from = clients[i % 3]!;
      const to = CODES[(i + 1) % 3]!;
      sent.push(from.sendPayment({ receiver: to, amount: 10 + (i % 40) }));
      i++;
    }, 50);

    let closed: Awaited<ReturnType<OperatorClient['post']>>;
    try {
      await sleep(10_000);
      closed = await settlement.post('/v1/admin/cycles/close');
      await sleep(10_000);
    } finally {
      // On arrête toujours la charge : un échec ne doit pas gêner les tests
      // suivants.
      clearInterval(loop);
    }
    const responses = await Promise.all(sent);

    expect(closed.status).toBe(200);
    expect(closed.body.status).toBe('CLOSED');
    expect(responses.length).toBeGreaterThan(300);
    expect(responses.every((r) => [201, 202].includes(r.status))).toBe(true);

    const ids = responses.map((r) => r.body.id);
    await waitUntil(
      async () => {
        const [{ n }] = await query(
          `SELECT count(*)::int AS n FROM payments WHERE id = ANY($1) AND status = 'RECEIVED'`,
          [ids],
        );
        return n === 0;
      },
      15_000,
      500,
    );

    const rows = await query(
      `SELECT id, status, cycle_id FROM payments WHERE id = ANY($1)`,
      [ids],
    );
    expect(rows).toHaveLength(ids.length);
    const [open] = await query(`SELECT id FROM cycles WHERE status = 'OPEN'`);
    for (const r of rows) {
      if (r.status === 'CLEARED') expect(r.cycle_id).toBe(closed.body.id);
      else expect([r.status, r.cycle_id]).toEqual(['ACCEPTED', open.id]);
    }
    expect(
      rows.filter((r) => r.cycle_id === closed.body.id).length,
    ).toBeGreaterThan(0);
    expect(rows.filter((r) => r.cycle_id === open.id).length).toBeGreaterThan(
      0,
    );

    const file = await settlement.get(
      `/v1/admin/cycles/${closed.body.id}/settlement-file?format=json`,
    );
    const expected = await query(
      `SELECT pa.code, COALESCE(SUM(CASE WHEN p.receiver_id = pa.id THEN p.amount ELSE 0 END) - SUM(CASE WHEN p.sender_id = pa.id THEN p.amount ELSE 0 END), 0)::text AS net
       FROM participants pa LEFT JOIN payments p ON p.cycle_id = $1 AND p.status = 'CLEARED' AND (p.sender_id = pa.id OR p.receiver_id = pa.id)
       JOIN cycle_balances cb ON cb.cycle_id = $1 AND cb.participant_id = pa.id
       GROUP BY pa.code ORDER BY pa.code`,
      [closed.body.id],
    );
    expect(
      file.body.positions.map((p: any) => ({
        code: p.participant,
        net: p.net,
      })),
    ).toEqual(expected);
    expect(
      file.body.positions.reduce((s: bigint, p: any) => s + BigInt(p.net), 0n),
    ).toBe(0n);
  });
});
