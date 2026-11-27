import { DomainError } from '@vendor/domain';
import { assertZeroSum, computeNetPositions } from './netting';

describe('multilateral netting', () => {
  it('computes each participant net position and the sum is zero', () => {
    const positions = computeNetPositions([
      { senderId: 'A', receiverId: 'B', amount: 100n },
      { senderId: 'B', receiverId: 'C', amount: 40n },
      { senderId: 'C', receiverId: 'A', amount: 10n },
    ]);
    expect(Object.fromEntries(positions)).toEqual({ A: -90n, B: 60n, C: 30n });
    expect(() => assertZeroSum(positions)).not.toThrow();
  });

  it('reports a broken zero-sum invariant', () => {
    expect(() =>
      assertZeroSum(
        new Map([
          ['A', -10n],
          ['B', 9n],
        ]),
      ),
    ).toThrow(DomainError);
  });

  it('includes participants with no payment at zero when asked', () => {
    const positions = computeNetPositions([], ['A', 'B']);
    expect(Object.fromEntries(positions)).toEqual({ A: 0n, B: 0n });
  });
});
