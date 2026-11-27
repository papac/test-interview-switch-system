import { nextAttemptDelay } from './retry-policy';

describe('nextAttemptDelay', () => {
  const created = new Date('2026-11-27T10:00:00Z');
  const at = (hours: number) => new Date(created.getTime() + hours * 3_600_000);

  it('backs off exponentially from one second', () => {
    expect(nextAttemptDelay(0, created, at(0))).toBe(1_000);
    expect(nextAttemptDelay(3, created, at(0))).toBe(8_000);
  });

  it('caps the delay at one hour', () => {
    expect(nextAttemptDelay(12, created, at(1))).toBe(3_600_000);
    expect(nextAttemptDelay(40, created, at(1))).toBe(3_600_000);
  });

  it('gives up after 24 hours of failures', () => {
    expect(nextAttemptDelay(30, created, at(25))).toBeNull();
  });
});
