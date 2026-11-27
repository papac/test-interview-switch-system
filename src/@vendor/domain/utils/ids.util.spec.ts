import { newId, paymentReference } from '@vendor/domain/utils/ids.util';

describe('ids', () => {
  it('generates time-ordered UUIDv7 identifiers', () => {
    const a = newId();
    const b = newId();
    expect(a).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(a < b).toBe(true);
  });

  it('formats a human payment reference from a sequence and a date', () => {
    expect(paymentReference(123, new Date('2026-11-27T10:00:00Z'))).toBe(
      'PAY-20261127-000123',
    );
  });
});
