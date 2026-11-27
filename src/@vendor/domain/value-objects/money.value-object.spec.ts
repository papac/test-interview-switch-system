import { DomainError } from '@vendor/domain/exception/domain.error';
import {
  MAX_PAYMENT_AMOUNT,
  parseAmount,
} from '@vendor/domain/value-objects/money.value-object';

describe('parseAmount', () => {
  it('accepts a positive integer within the cap', () => {
    expect(parseAmount(1000)).toBe(1000n);
    expect(parseAmount(Number(MAX_PAYMENT_AMOUNT))).toBe(MAX_PAYMENT_AMOUNT);
  });

  it.each([
    ['1000'],
    [10.5],
    [0],
    [-5],
    [5_000_001],
    [2 ** 53 + 2],
    [null],
    [undefined],
    [Number.NaN],
  ])('rejects %p with VALIDATION_FAILED', (raw) => {
    expect.assertions(2);
    try {
      parseAmount(raw);
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).code).toBe('VALIDATION_FAILED');
    }
  });
});
