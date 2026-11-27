import { DomainError } from '@vendor/domain';
import { LedgerUnavailableError } from '@vendor/domain/ports';
import { paymentsWorld, principalOf } from '@tests/fakes/payments-world';
import { CancelPaymentService } from './cancel-payment.service';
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
  const initiate = new InitiatePaymentService(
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
  const cancel = new CancelPaymentService(
    w.payments,
    w.cycles,
    w.gate,
    w.ledger,
    w.outbox,
    w.audit,
    w.clock,
    w.logger,
  );
  const pay = async (amount = 400_000n) =>
    (
      await initiate.execute({
        principal: principalOf('alpha-pay'),
        receiverCode: 'beta-mobile',
        amount,
        type: 'TRANSFER',
        idempotencyKey: `k${Math.random()}`,
        requestHash: 'h',
      })
    ).payment;
  return { w, cancel, pay };
}

const codeOf = async (p: Promise<unknown>) =>
  p.then(
    () => 'OK',
    (e: DomainError) => e.code,
  );

describe('CancelPaymentService', () => {
  it('reverses the ledger entry and notifies both parties', async () => {
    const { w, cancel, pay } = await setup();
    const p = await pay();
    w.outbox.events.length = 0;
    const cancelled = await cancel.execute({
      principal: principalOf('alpha-pay'),
      paymentId: p.id,
    });
    expect(cancelled.status).toBe('CANCELLED');
    expect(await w.balanceOf('alpha-pay')).toBe(1_000_000n);
    expect(await w.balanceOf('beta-mobile')).toBe(1_000_000n);
    expect(w.ledger.references_()).toContain(`cancel:${p.id}`);
    expect(w.outbox.events.map((e) => e.type)).toEqual([
      'payment.cancelled',
      'payment.cancelled',
    ]);
  });

  it('keeps the cancellation when the post-write breach check cannot read the ledger', async () => {
    const { w, cancel, pay } = await setup();
    const p = await pay();
    w.ledger.getBalance = async () => {
      throw new LedgerUnavailableError('ledger read failed');
    };
    const cancelled = await cancel.execute({
      principal: principalOf('alpha-pay'),
      paymentId: p.id,
    });
    expect(cancelled.status).toBe('CANCELLED');
    expect((await w.payments.findById(p.id))!.status).toBe('CANCELLED');
    expect(w.logger.lines.map((l) => l.msg)).toContain(
      'limit.breach_check_failed',
    );
  });

  it('is idempotent: a second cancel changes nothing', async () => {
    const { w, cancel, pay } = await setup();
    const p = await pay();
    await cancel.execute({
      principal: principalOf('alpha-pay'),
      paymentId: p.id,
    });
    await cancel.execute({
      principal: principalOf('alpha-pay'),
      paymentId: p.id,
    });
    expect(
      w.ledger.references_().filter((r) => r.startsWith('cancel:')),
    ).toHaveLength(1);
  });

  it('refuses the receiver and third parties, and audits the refusal', async () => {
    const { w, cancel, pay } = await setup();
    const p = await pay();
    expect(
      await codeOf(
        cancel.execute({
          principal: principalOf('beta-mobile'),
          paymentId: p.id,
        }),
      ),
    ).toBe('FORBIDDEN');
    expect(
      await codeOf(
        cancel.execute({
          principal: principalOf('gamma-bank'),
          paymentId: p.id,
        }),
      ),
    ).toBe('FORBIDDEN');
    expect(w.audit.entries.map((e) => [e.actorId, e.outcome])).toEqual([
      ['beta-mobile', 'DENIED'],
      ['gamma-bank', 'DENIED'],
    ]);
  });

  it('refuses once the cycle is closing', async () => {
    const { w, cancel, pay } = await setup();
    const p = await pay();
    w.cycle.startClosing(w.clock.now());
    await w.cycles.save(w.cycle);
    expect(
      await codeOf(
        cancel.execute({
          principal: principalOf('alpha-pay'),
          paymentId: p.id,
        }),
      ),
    ).toBe('CYCLE_CLOSED');
  });

  it('allows a cancellation that pushes the receiver beyond its own limit, and reports it', async () => {
    const { w, cancel, pay } = await setup();
    const p = await pay(400_000n);
    // beta dépense ce qu'il a reçu : sa position nette revient à -1 000 000.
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
    const initiate = new InitiatePaymentService(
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
    await initiate.execute({
      principal: principalOf('beta-mobile'),
      receiverCode: 'gamma-bank',
      amount: 1_400_000n,
      type: 'TRANSFER',
      idempotencyKey: 'b1',
      requestHash: 'h',
    });
    await cancel.execute({
      principal: principalOf('alpha-pay'),
      paymentId: p.id,
    });
    expect(await w.balanceOf('beta-mobile')).toBe(-400_000n);
    expect(w.logger.lines.map((l) => l.msg)).toContain(
      'limit.breached_by_cancellation',
    );
  });
});
