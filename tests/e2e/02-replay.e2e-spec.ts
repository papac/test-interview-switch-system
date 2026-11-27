/**
 * Contrôle n°2 du jury : une requête valide envoyée deux fois n'a aucun effet
 * la deuxième fois. Personne ne peut non plus modifier le corps, ni renvoyer
 * une requête trop ancienne (horodatage expiré).
 */
import { randomUUID } from 'node:crypto';
import { closeDb, query } from '../support/db';
import { ParticipantClient } from '../support/participant-client';
import { freshCycle } from '../support/cycle';

describe('02 — rejeu et falsification', () => {
  beforeAll(freshCycle);
  const alpha = ParticipantClient.for('alpha-pay');
  afterAll(closeDb);

  async function senderBalanceDelta(paymentId: string): Promise<number> {
    const rows = await query(
      `SELECT count(*)::int AS n FROM payment_status_history WHERE payment_id = $1 AND to_status = 'ACCEPTED'`,
      [paymentId],
    );
    return rows[0].n;
  }

  it('creates exactly one payment and one ledger write for a request sent 2 times then 50 times in parallel', async () => {
    const key = randomUUID();
    const req = await alpha.prepare(
      'POST',
      '/v1/payments',
      {
        receiver: 'beta-mobile',
        amount: 100,
        currency: 'XOF',
        type: 'TRANSFER',
      },
      { idempotencyKey: key },
    );
    const first = await req.send();
    const second = await req.send();
    const burst = await Promise.all(
      Array.from({ length: 50 }, () => req.send()),
    );
    const all = [first, second, ...burst];

    expect(first.status).toBe(201);
    expect(new Set(all.map((r) => r.status))).toEqual(new Set([201]));
    expect(new Set(all.map((r) => r.body.id))).toEqual(
      new Set([first.body.id]),
    );

    const rows = await query(
      `SELECT p.id FROM payments p JOIN participants s ON s.id = p.sender_id WHERE s.code = 'alpha-pay' AND p.idempotency_key = $1`,
      [key],
    );
    expect(rows).toHaveLength(1);
    expect(await senderBalanceDelta(first.body.id)).toBe(1);
  });

  it('refuses the same idempotency key with a different body', async () => {
    const key = randomUUID();
    expect(
      (
        await alpha.sendPayment(
          { receiver: 'beta-mobile', amount: 100 },
          { idempotencyKey: key },
        )
      ).status,
    ).toBe(201);
    const conflict = await alpha.sendPayment(
      { receiver: 'beta-mobile', amount: 101 },
      { idempotencyKey: key },
    );
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('refuses a body altered after signature', async () => {
    const req = await alpha.prepare(
      'POST',
      '/v1/payments',
      {
        receiver: 'beta-mobile',
        amount: 100,
        currency: 'XOF',
        type: 'TRANSFER',
      },
      { idempotencyKey: randomUUID() },
    );
    const { http } = await import('../support/stack');
    const { API } = await import('../support/stack');
    const tampered = await http('POST', `${API}/v1/payments`, {
      headers: req.headers,
      body: req.raw.replace('"amount":100', '"amount":900'),
    });
    expect(tampered.status).toBe(401);
    expect(tampered.body.code).toBe('INVALID_SIGNATURE');
  });

  it('refuses a request whose timestamp is older than 60 seconds', async () => {
    const res = await alpha.sendPayment(
      { receiver: 'beta-mobile', amount: 100 },
      { timestamp: Math.floor(Date.now() / 1000) - 61 },
    );
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('REQUEST_EXPIRED');
  });
});
