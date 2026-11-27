import { DomainError } from '@vendor/domain';
import { InitiatePaymentService } from '@app/payments/core/application/services/initiate-payment.service';
import { ResolvePendingPaymentService } from '@app/payments/core/application/services/resolve-pending-payment.service';
import { paymentsWorld, principalOf } from '@tests/fakes/payments-world';
import { AdjustLimitService } from './adjust-limit.service';
import { GetPositionService } from './get-position.service';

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
  const adjust = new AdjustLimitService(
    w.cycles,
    w.gate,
    w.ledger,
    w.participants,
    w.logger,
  );
  const position = new GetPositionService(w.cycles, w.ledger);
  const pay = (amount: bigint) =>
    initiate.execute({
      principal: principalOf('alpha-pay'),
      receiverCode: 'beta-mobile',
      amount,
      type: 'TRANSFER',
      idempotencyKey: `k${Math.random()}`,
      requestHash: 'h',
    });
  return { w, adjust, position, pay };
}

describe('AdjustLimitService', () => {
  it('lowers a limit below the current exposure: the next outgoing payment is refused', async () => {
    const { w, adjust, position, pay } = await setup();
    await pay(600_000n);
    await adjust.execute({ code: 'alpha-pay', newLimit: 400_000n });
    expect(await w.balanceOf('alpha-pay')).toBe(-200_000n);
    expect(w.ledger.transfers.at(-1)).toMatchObject({
      reference: `limit-adj:${w.cycle.id}:alpha-pay:1`,
      amount: 600_000n,
      destination: '@limits',
    });
    expect((await pay(1n)).outcome).toBe('REJECTED');
    expect(await position.execute('id-alpha-pay')).toEqual({
      cycle: 1,
      limit: '400000',
      net: '-600000',
      available: '-200000',
    });
  });

  it('raises a limit with an entry in the other direction and numbers successive adjustments', async () => {
    const { w, adjust } = await setup();
    await adjust.execute({ code: 'alpha-pay', newLimit: 1_500_000n });
    await adjust.execute({ code: 'alpha-pay', newLimit: 1_200_000n });
    const refs = w.ledger.transfers.slice(-2);
    expect(refs[0]).toMatchObject({
      reference: `limit-adj:${w.cycle.id}:alpha-pay:1`,
      source: '@limits',
      amount: 500_000n,
    });
    expect(refs[1]).toMatchObject({
      reference: `limit-adj:${w.cycle.id}:alpha-pay:2`,
      destination: '@limits',
      amount: 300_000n,
    });
    expect((await w.participants.findByCode('alpha-pay'))!.exposureLimit).toBe(
      1_200_000n,
    );
    expect(await w.balanceOf('alpha-pay')).toBe(1_200_000n);
  });

  it('locks the participant cycle balance row before computing the adjustment (concurrent adjustments)', async () => {
    const { w, adjust } = await setup();
    const locks: (string | undefined)[] = [];
    const original = w.cycles.balanceOf.bind(w.cycles);
    w.cycles.balanceOf = async (
      cycleId: string,
      participantId: string,
      lock?: 'update',
    ) => {
      locks.push(lock);
      return original(cycleId, participantId);
    };
    await adjust.execute({ code: 'alpha-pay', newLimit: 1_100_000n });
    expect(locks).toEqual(['update']);
  });

  it('refuses an unknown participant and a non-positive limit', async () => {
    const { adjust } = await setup();
    await expect(
      adjust.execute({ code: 'nobody', newLimit: 1n }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      adjust.execute({ code: 'alpha-pay', newLimit: 0n }),
    ).rejects.toBeInstanceOf(DomainError);
  });
});
