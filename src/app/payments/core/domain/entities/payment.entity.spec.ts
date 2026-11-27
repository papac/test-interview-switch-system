import { DomainError } from '@vendor/domain';
import { Payment } from './payment.entity';

const at = new Date('2026-11-27T10:00:00Z');
const receive = () =>
  Payment.receive({
    id: 'p1',
    reference: 'PAY-20261127-000001',
    senderId: 'alpha',
    senderCode: 'alpha-pay',
    receiverId: 'beta',
    receiverCode: 'beta-mobile',
    amount: 1000n,
    currency: 'XOF',
    type: 'TRANSFER',
    cycleId: 'c1',
    idempotencyKey: 'k1',
    requestHash: 'h1',
    createdAt: at,
  });

const code = (fn: () => void) => {
  try {
    fn();
    return 'OK';
  } catch (e) {
    return (e as DomainError).code;
  }
};

describe('Payment', () => {
  it('starts RECEIVED and can be accepted then cancelled', () => {
    const p = receive();
    expect(p.status).toBe('RECEIVED');
    p.accept('txn-1', at);
    p.cancel('txn-2', at);
    expect(p.status).toBe('CANCELLED');
    expect(p.pullTransitions().map((t) => `${t.from ?? '∅'}→${t.to}`)).toEqual([
      '∅→RECEIVED',
      'RECEIVED→ACCEPTED',
      'ACCEPTED→CANCELLED',
    ]);
  });

  it('follows ACCEPTED → CLEARED → SETTLED', () => {
    const p = receive();
    p.accept(undefined, at);
    p.clear(at);
    p.settle(at);
    expect(p.status).toBe('SETTLED');
  });

  it('refuses invalid transitions', () => {
    const rejected = receive();
    rejected.reject('EXPOSURE_LIMIT_EXCEEDED', at);
    expect(code(() => rejected.accept('t', at))).toBe('INVALID_TRANSITION');
    const cancelled = receive();
    cancelled.accept('t', at);
    cancelled.cancel('c', at);
    expect(code(() => cancelled.clear(at))).toBe('INVALID_TRANSITION');
  });

  it('keeps the rejection reason', () => {
    const p = receive();
    p.reject('EXPOSURE_LIMIT_EXCEEDED', at);
    expect(p.rejectionReason).toBe('EXPOSURE_LIMIT_EXCEEDED');
  });
});
