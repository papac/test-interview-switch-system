import { DomainError } from '../../../shared/kernel';
import { Cycle } from './cycle';

const at = new Date('2026-11-27T11:00:00Z');

describe('Cycle', () => {
  it('goes PENDING → OPEN → CLOSING → CLOSED → SETTLED', () => {
    const c = Cycle.create('c1', 1);
    expect(c.status).toBe('PENDING');
    c.open(at);
    c.startClosing(at);
    c.markStep('SWITCHED');
    c.close(at);
    c.settle(at);
    expect(c.status).toBe('SETTLED');
    expect(c.closingStep).toBe('SWITCHED');
  });

  it('refuses to settle an open cycle', () => {
    const c = Cycle.create('c1', 1);
    c.open(at);
    expect(() => c.settle(at)).toThrow(DomainError);
    try {
      c.settle(at);
    } catch (e) {
      expect((e as DomainError).code).toBe('INVALID_TRANSITION');
    }
  });

  it('only records closing steps while CLOSING', () => {
    const c = Cycle.create('c1', 1);
    c.open(at);
    expect(() => c.markStep('SWITCHED')).toThrow(DomainError);
  });
});
