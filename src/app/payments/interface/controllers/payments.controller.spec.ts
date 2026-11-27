import { DomainError } from '@vendor/domain';
import { principalOf } from '@tests/fakes/payments-world';
import { PaymentsController } from './payments.controller';

describe('PaymentsController — validation', () => {
  const calls: unknown[] = [];
  const bus = { execute: async (c: unknown) => void calls.push(c) };
  const controller = new PaymentsController(bus as any, bus as any);
  const res = { status: () => res } as any;
  const req = (body: unknown) =>
    ({ rawBody: Buffer.from(JSON.stringify(body)), body }) as any;
  const valid = {
    receiver: 'beta-mobile',
    amount: 1000,
    currency: 'XOF',
    type: 'TRANSFER',
  };

  it.each([['1000'], [10.5], [0], [-1], [5_000_001], [9007199254740993]])(
    'rejects malformed amount %p',
    async (amount) => {
      const body = { ...valid, amount };
      await expect(
        controller.initiate(
          principalOf('alpha-pay'),
          'idem-1',
          req(body),
          body,
          res,
        ),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
      expect(calls).toHaveLength(0);
    },
  );

  it('requires an Idempotency-Key header', async () => {
    await expect(
      controller.initiate(
        principalOf('alpha-pay'),
        undefined,
        req(valid),
        valid,
        res,
      ),
    ).rejects.toBeInstanceOf(DomainError);
    expect(calls).toHaveLength(0);
  });

  it('rejects an unknown payment type and currency', async () => {
    for (const body of [
      { ...valid, type: 'CASHOUT' },
      { ...valid, currency: 'EUR' },
      { amount: 1000 },
    ]) {
      await expect(
        controller.initiate(
          principalOf('alpha-pay'),
          'idem-1',
          req(body),
          body,
          res,
        ),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    expect(calls).toHaveLength(0);
  });
});
