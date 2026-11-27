import { Payment } from '../../domain/entities/payment.entity';
import { paymentsWorld } from '@tests/fakes/payments-world';
import { ResolvePendingPaymentService } from './resolve-pending-payment.service';
import { RecoverPendingPaymentsService } from './recover-pending-payments.service';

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
  const received = async (
    id: string,
    amount = 1_000n,
    createdAt = w.clock.now(),
  ) => {
    const p = Payment.receive({
      id,
      reference: `PAY-${id}`,
      senderId: 'id-alpha-pay',
      senderCode: 'alpha-pay',
      receiverId: 'id-beta-mobile',
      receiverCode: 'beta-mobile',
      amount,
      currency: 'XOF',
      type: 'TRANSFER',
      cycleId: w.cycle.id,
      idempotencyKey: id,
      requestHash: 'h',
      createdAt,
    });
    await w.payments.insert(p);
    return p;
  };
  return { w, resolve, received };
}

describe('ResolvePendingPaymentService (re-post)', () => {
  it('resolves to ACCEPTED when the ledger already holds the entry (DUPLICATE)', async () => {
    const { w, resolve, received } = await setup();
    const p = await received('p1');
    const src = (await w.cycles.balanceOf(w.cycle.id, 'id-alpha-pay'))!
      .blnkBalanceId;
    const dst = (await w.cycles.balanceOf(w.cycle.id, 'id-beta-mobile'))!
      .blnkBalanceId;
    await w.ledger.transfer({
      reference: `pay:${p.id}`,
      amount: 1_000n,
      source: src,
      destination: dst,
      allowOverdraft: false,
      metadata: {},
    });
    const out = await resolve.execute(p.id, ['OPEN']);
    expect(out.status).toBe('ACCEPTED');
    expect(await w.balanceOf('alpha-pay')).toBe(999_000n);
  });

  it('resolves to REJECTED when the re-post exceeds the limit', async () => {
    const { resolve, received } = await setup();
    const p = await received('p2', 1_000_001n);
    expect((await resolve.execute(p.id, ['OPEN'])).status).toBe('REJECTED');
  });

  it('leaves the payment RECEIVED when its cycle is no longer in an allowed status', async () => {
    const { w, resolve, received } = await setup();
    const p = await received('p3');
    w.cycle.startClosing(w.clock.now());
    await w.cycles.save(w.cycle);
    expect((await resolve.execute(p.id, ['OPEN'])).status).toBe('RECEIVED');
    expect((await resolve.execute(p.id, ['OPEN', 'CLOSING'])).status).toBe(
      'ACCEPTED',
    );
  });

  it('does not touch the ledger for a payment already resolved', async () => {
    const { w, resolve, received } = await setup();
    const p = await received('p4');
    await resolve.execute(p.id, ['OPEN']);
    const writes = w.ledger.transfers.length;
    await resolve.execute(p.id, ['OPEN']);
    expect(w.ledger.transfers.length).toBe(writes);
  });
});

describe('ResolvePendingPaymentService (position lock)', () => {
  it('holds the participants lock only around the ledger write', async () => {
    const w = await paymentsWorld();
    const calls: string[] = [];
    const lock = {
      withLock: async <T>(ids: string[], fn: () => Promise<T>) => {
        calls.push(`lock:${[...ids].sort().join(',')}`);
        const r = await fn();
        calls.push('unlock');
        return r;
      },
    };
    const ledger = Object.assign(Object.create(w.ledger), {
      transfer: async (t: any) => {
        calls.push(`transfer:${t.reference.split(':')[0]}`);
        return w.ledger.transfer(t);
      },
    });
    const resolve = new ResolvePendingPaymentService(
      w.payments,
      w.cycles,
      w.gate,
      ledger,
      w.outbox,
      w.participants,
      w.clock,
      w.logger,
      lock,
    );
    const p = Payment.receive({
      id: 'p-lock',
      reference: 'PAY-lock',
      senderId: 'id-gamma-bank',
      senderCode: 'gamma-bank',
      receiverId: 'id-alpha-pay',
      receiverCode: 'alpha-pay',
      amount: 10n,
      currency: 'XOF',
      type: 'TRANSFER',
      cycleId: w.cycle.id,
      idempotencyKey: 'lock',
      requestHash: 'h',
      createdAt: w.clock.now(),
    });
    await w.payments.insert(p);
    await resolve.execute(p.id, ['OPEN']);
    expect(calls).toEqual([
      'lock:id-alpha-pay,id-gamma-bank',
      'transfer:pay',
      'unlock',
    ]);
  });
});

describe('RecoverPendingPaymentsService', () => {
  it('resolves RECEIVED payments older than 10 seconds of open cycles and skips recent ones', async () => {
    const { w, resolve, received } = await setup();
    const old = await received(
      'old',
      1_000n,
      new Date(w.clock.now().getTime() - 11_000),
    );
    const fresh = await received(
      'fresh',
      1_000n,
      new Date(w.clock.now().getTime() - 2_000),
    );
    const recover = new RecoverPendingPaymentsService(
      w.payments,
      resolve,
      w.clock,
      w.logger,
    );
    expect(await recover.execute()).toEqual({
      resolved: 1,
      stillPending: 0,
      errors: 0,
    });
    expect((await w.payments.findById(old.id))!.status).toBe('ACCEPTED');
    expect((await w.payments.findById(fresh.id))!.status).toBe('RECEIVED');
  });

  it('keeps going when one payment cannot be resolved yet', async () => {
    const { w, resolve, received } = await setup();
    await received('a', 1_000n, new Date(w.clock.now().getTime() - 60_000));
    await received('b', 1_000n, new Date(w.clock.now().getTime() - 60_000));
    w.ledger.unavailable = true;
    const recover = new RecoverPendingPaymentsService(
      w.payments,
      resolve,
      w.clock,
      w.logger,
    );
    expect(await recover.execute()).toEqual({
      resolved: 0,
      stillPending: 2,
      errors: 0,
    });
  });
});
