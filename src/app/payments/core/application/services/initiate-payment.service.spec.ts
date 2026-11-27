import { DomainError } from '@vendor/domain';
import { paymentsWorld, principalOf } from '@tests/fakes/payments-world';
import { InitiatePaymentService } from './initiate-payment.service';
import { ResolvePendingPaymentService } from './resolve-pending-payment.service';

async function setup() {
  const w = await paymentsWorld();
  const resolve = new ResolvePendingPaymentService(
    w.payments,
    w.cycles,
    w.gate,
    w.ledger,
    w.outbox,
    w.participants,
    w.clock,
    w.logger,
  );
  const service = new InitiatePaymentService(
    w.payments,
    w.participants,
    w.gate,
    w.outbox,
    w.flags,
    resolve,
    w.runner,
    w.clock,
    w.logger,
  );
  const send = (
    from: string,
    input: Partial<Parameters<InitiatePaymentService['execute']>[0]> = {},
  ) =>
    service.execute({
      principal: principalOf(from),
      receiverCode: 'beta-mobile',
      amount: 1_000n,
      type: 'TRANSFER',
      idempotencyKey: `k-${Math.random()}`,
      requestHash: 'h',
      ...input,
    });
  return { w, service, send };
}

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return 'OK';
  } catch (e) {
    return (e as DomainError).code;
  }
}

describe('InitiatePaymentService', () => {
  it('accepts a payment within the limit, moves positions in the ledger and notifies both parties', async () => {
    const { w, send } = await setup();
    const r = await send('alpha-pay', { amount: 250_000n });
    expect(r.outcome).toBe('ACCEPTED');
    expect(r.payment.status).toBe('ACCEPTED');
    expect(await w.balanceOf('alpha-pay')).toBe(750_000n);
    expect(await w.balanceOf('beta-mobile')).toBe(1_250_000n);
    expect(w.outbox.events.map((e) => [e.type, e.participantId])).toEqual([
      ['payment.accepted', 'id-alpha-pay'],
      ['payment.accepted', 'id-beta-mobile'],
    ]);
    expect(w.ledger.references_()).toContain(`pay:${r.payment.id}`);
  });

  it('rejects a payment that would exceed the exposure limit and notifies the sender only', async () => {
    const { w, send } = await setup();
    const r = await send('alpha-pay', { amount: 1_000_001n });
    expect(r.outcome).toBe('REJECTED');
    expect(r.payment.rejectionReason).toBe('EXPOSURE_LIMIT_EXCEEDED');
    expect(await w.balanceOf('alpha-pay')).toBe(1_000_000n);
    expect(w.outbox.events.map((e) => [e.type, e.participantId])).toEqual([
      ['payment.rejected', 'id-alpha-pay'],
    ]);
  });

  it('counts received payments in the net position (receiving restores headroom)', async () => {
    const { send } = await setup();
    expect((await send('alpha-pay', { amount: 1_000_000n })).outcome).toBe(
      'ACCEPTED',
    );
    expect((await send('alpha-pay', { amount: 1n })).outcome).toBe('REJECTED');
    await send('beta-mobile', { receiverCode: 'alpha-pay', amount: 300_000n });
    expect((await send('alpha-pay', { amount: 300_000n })).outcome).toBe(
      'ACCEPTED',
    );
  });

  it('returns 202-style PENDING and leaves RECEIVED when the ledger is unavailable', async () => {
    const { w, send } = await setup();
    w.ledger.unavailable = true;
    const r = await send('alpha-pay');
    expect(r.outcome).toBe('PENDING');
    expect(r.payment.status).toBe('RECEIVED');
    expect(w.outbox.events).toEqual([]);
    expect(w.logger.lines.map((l) => l.msg)).toContain('payment.pending');
  });

  it('replays the original result for the same idempotency key and request, without a second ledger write', async () => {
    const { w, send } = await setup();
    const first = await send('alpha-pay', {
      idempotencyKey: 'same',
      requestHash: 'h1',
    });
    const again = await send('alpha-pay', {
      idempotencyKey: 'same',
      requestHash: 'h1',
    });
    expect(again.payment.id).toBe(first.payment.id);
    expect(again.outcome).toBe(first.outcome);
    expect(
      w.ledger.transfers.filter((t) => t.reference.startsWith('pay:')),
    ).toHaveLength(1);
  });

  it('refuses the same idempotency key with a different request', async () => {
    const { send } = await setup();
    await send('alpha-pay', { idempotencyKey: 'same', requestHash: 'h1' });
    expect(
      await codeOf(
        send('alpha-pay', { idempotencyKey: 'same', requestHash: 'h2' }),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('refuses a payment to oneself', async () => {
    const { send } = await setup();
    expect(await codeOf(send('alpha-pay', { receiverCode: 'alpha-pay' }))).toBe(
      'INVALID_RECEIVER',
    );
  });

  it('records a payment to an unknown or suspended receiver as REJECTED', async () => {
    const { w, send } = await setup();
    const unknown = await send('alpha-pay', { receiverCode: 'nobody' });
    expect(unknown).toMatchObject({ outcome: 'REJECTED' });
    expect(unknown.payment.rejectionReason).toBe('RECEIVER_UNAVAILABLE');
    (await w.participants.findByCode('gamma-bank'))!.suspend();
    expect(
      (await send('alpha-pay', { receiverCode: 'gamma-bank' })).payment
        .rejectionReason,
    ).toBe('RECEIVER_UNAVAILABLE');
  });

  it('refuses a MERCHANT payment when the flag is off for the sender', async () => {
    const { send } = await setup();
    expect((await send('alpha-pay', { type: 'MERCHANT' })).outcome).toBe(
      'ACCEPTED',
    );
    expect(await codeOf(send('gamma-bank', { type: 'MERCHANT' }))).toBe(
      'FEATURE_DISABLED',
    );
  });

  it('refuses a participant under onboarding until its flag is on', async () => {
    const { w, send } = await setup();
    expect(await codeOf(send('delta-wallet'))).toBe('FEATURE_DISABLED');
    w.flags.enabled['participant.onboarding'] = ['delta-wallet'];
    expect((await send('delta-wallet')).outcome).toBe('ACCEPTED');
  });
});
