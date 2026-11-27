import { DomainError } from '@vendor/domain';
import { InitiatePaymentService } from '@app/payments/core/application/services/initiate-payment.service';
import { ResolvePendingPaymentService } from '@app/payments/core/application/services/resolve-pending-payment.service';
import { CancelPaymentService } from '@app/payments/core/application/services/cancel-payment.service';
import { PaymentsOfCycleAdapter } from '@app/payments/infrastructure/adapters/payments-of-cycle.adapter';
import {
  InMemoryCloseLock,
  InMemorySettlementFiles,
  paymentsWorld,
  principalOf,
} from '@tests/fakes/payments-world';
import { Cycle } from '../../domain/entities/cycle.entity';
import { ProvisionCycleService } from './provision-cycle.service';
import { CloseCycleService } from './close-cycle.service';
import { SettleCycleService } from './settle-cycle.service';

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
  const ofCycle = new PaymentsOfCycleAdapter(w.payments, resolve);
  const files = new InMemorySettlementFiles();
  const provision = new ProvisionCycleService(
    w.cycles,
    w.participants,
    w.ledger,
    w.clock,
    'test',
  );
  const closeLock = new InMemoryCloseLock();
  const close = new CloseCycleService(
    w.cycles,
    w.gate,
    provision,
    w.ledger,
    ofCycle,
    w.outbox,
    w.flags,
    files,
    w.runner,
    w.clock,
    w.logger,
    600,
    0,
    closeLock,
  );
  const settle = new SettleCycleService(
    w.cycles,
    w.ledger,
    ofCycle,
    w.outbox,
    w.runner,
    w.clock,
    w.logger,
  );
  const pay = (from: string, to: string, amount: bigint) =>
    initiate.execute({
      principal: principalOf(from),
      receiverCode: to,
      amount,
      type: 'TRANSFER',
      idempotencyKey: `k${Math.random()}`,
      requestHash: 'h',
    });
  return { w, close, settle, pay, cancel, files, closeLock };
}

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => 'OK',
    (e: DomainError) => e.code,
  );

describe('CloseCycleService', () => {
  it('switches to a new open cycle, releases limits, reconciles and emits the settlement file', async () => {
    const { w, close, pay, cancel, files } = await setup();
    await pay('alpha-pay', 'beta-mobile', 100n);
    await pay('beta-mobile', 'gamma-bank', 40n);
    await pay('gamma-bank', 'alpha-pay', 10n);
    const cancelled = (await pay('alpha-pay', 'gamma-bank', 500n)).payment;
    await cancel.execute({
      principal: principalOf('alpha-pay'),
      paymentId: cancelled.id,
    });
    w.outbox.events.length = 0;

    const closed = await close.execute({ trigger: 'OPERATOR' });

    expect(closed.status).toBe('CLOSED');
    expect(closed.closingStep).toBe('FILE_EMITTED');
    const next = await w.cycles.findOpen();
    expect(next!.seq).toBe(2);
    expect(
      w.ledger
        .references_()
        .filter((r) => r.startsWith(`limit-release:${closed.id}`))
        .sort(),
    ).toEqual(
      ['alpha-pay', 'beta-mobile', 'delta-wallet', 'gamma-bank'].map(
        (c) => `limit-release:${closed.id}:${c}`,
      ),
    );
    const file = JSON.parse(files.get(closed.id, 'JSON')!.content);
    expect(file.positions).toEqual([
      { participant: 'alpha-pay', net: '-90', direction: 'PAY' },
      { participant: 'beta-mobile', net: '60', direction: 'RECEIVE' },
      { participant: 'delta-wallet', net: '0', direction: 'NONE' },
      { participant: 'gamma-bank', net: '30', direction: 'RECEIVE' },
    ]);
    expect([...w.payments.rows.values()].map((p) => p.status).sort()).toEqual([
      'CANCELLED',
      'CLEARED',
      'CLEARED',
      'CLEARED',
    ]);
    expect(
      w.outbox.events.filter((e) => e.type === 'cycle.closed'),
    ).toHaveLength(4);
    expect(
      w.outbox.events.find(
        (e) =>
          e.type === 'settlement.position' &&
          e.participantId === 'id-alpha-pay',
      )!.payload,
    ).toMatchObject({ net: '-90', direction: 'PAY' });
  });

  it('puts payments arriving after the switch in the new cycle', async () => {
    const { w, close, pay } = await setup();
    await pay('alpha-pay', 'beta-mobile', 100n);
    const closed = await close.execute({ trigger: 'OPERATOR' });
    const after = (await pay('alpha-pay', 'beta-mobile', 7n)).payment;
    expect(after.cycleId).not.toBe(closed.id);
    expect(after.cycleId).toBe((await w.cycles.findOpen())!.id);
  });

  it('rejects a close while another one holds the close lock (only one runs)', async () => {
    const { w, close, pay } = await setup();
    await pay('alpha-pay', 'beta-mobile', 100n);
    const [a, b] = await Promise.allSettled([
      close.execute({ trigger: 'OPERATOR' }),
      close.execute({ trigger: 'SCHEDULE' }),
    ]);
    const outcomes = [a, b]
      .map((r) =>
        r.status === 'fulfilled' ? 'CLOSED' : (r.reason as DomainError).code,
      )
      .sort();
    expect(outcomes).toEqual(['CLOSED', 'CYCLE_CLOSED']);
    expect(
      [...w.cycles.cycles.values()].filter((c) => c.status === 'CLOSED'),
    ).toHaveLength(1);
    expect(
      w.outbox.events.filter((e) => e.type === 'cycle.closed'),
    ).toHaveLength(4);
  });

  it('lets an operator resume a close left CLOSING by an interrupted run', async () => {
    const { w, close, pay } = await setup();
    await pay('alpha-pay', 'beta-mobile', 100n);
    const first = await close.execute({ trigger: 'OPERATOR' });
    const c = (await w.cycles.findById(first.id))!;
    await w.cycles.save(
      Cycle.restore({
        ...c.toProps(),
        status: 'CLOSING',
        closingStep: 'RECONCILED',
        closedAt: undefined,
      }),
    );
    const resumed = await close.execute({ trigger: 'OPERATOR' });
    expect(resumed.id).toBe(first.id);
    expect(resumed.status).toBe('CLOSED');
  });

  it('resumes from the last recorded step without writing limit releases twice', async () => {
    const { w, close, pay } = await setup();
    await pay('alpha-pay', 'beta-mobile', 100n);
    const first = await close.execute({ trigger: 'OPERATOR' });
    const writes = w.ledger.transfers.length;
    // On simule un crash après LIMITS_RELEASED : le cycle revient en CLOSING à
    // cette étape.
    const c = (await w.cycles.findById(first.id))!;
    await w.cycles.save(
      Cycle.restore({
        ...c.toProps(),
        status: 'CLOSING',
        closingStep: 'LIMITS_RELEASED',
        closedAt: undefined,
      }),
    );
    const resumed = await close.execute({ trigger: 'SCHEDULE' });
    expect(resumed.status).toBe('CLOSED');
    expect(w.ledger.transfers.length).toBe(writes);
  });

  it('stays CLOSING and emits no file when the ledger and the payments disagree', async () => {
    const { w, close, pay, files } = await setup();
    await pay('alpha-pay', 'beta-mobile', 100n);
    const bal = (await w.cycles.balanceOf(w.cycle.id, 'id-gamma-bank'))!;
    await w.ledger.transfer({
      reference: 'stray',
      amount: 5n,
      source: '@elsewhere',
      destination: bal.blnkBalanceId,
      allowOverdraft: true,
      metadata: {},
    });
    expect(await codeOf(close.execute({ trigger: 'OPERATOR' }))).toBe(
      'INVALID_TRANSITION',
    );
    expect((await w.cycles.findById(w.cycle.id))!.status).toBe('CLOSING');
    expect(files.get(w.cycle.id, 'JSON')).toBeUndefined();
    expect(w.logger.lines.map((l) => l.msg)).toContain(
      'cycle.reconciliation_failed',
    );
  });

  it('adds a simulated USDC instruction for participants with the flag', async () => {
    const { w, close, pay, files } = await setup();
    w.flags.enabled['settlement.usdc'] = ['gamma-bank'];
    await pay('alpha-pay', 'gamma-bank', 6_000n);
    const closed = await close.execute({ trigger: 'OPERATOR' });
    expect(
      JSON.parse(files.get(closed.id, 'USDC_INSTRUCTION')!.content)
        .instructions,
    ).toEqual([
      { participant: 'gamma-bank', usdc: '10.000000', direction: 'RECEIVE' },
    ]);
  });
});

describe('CloseCycleService.resumeIfClosing', () => {
  it('does nothing when no cycle is closing (never closes an open cycle at boot)', async () => {
    const { w, close } = await setup();
    expect(await close.resumeIfClosing()).toBeNull();
    expect((await w.cycles.findOpen())!.id).toBe(w.cycle.id);
  });
});

describe('SettleCycleService', () => {
  it('brings every cycle balance back to zero and marks payments SETTLED', async () => {
    const { w, close, settle, pay } = await setup();
    await pay('alpha-pay', 'beta-mobile', 100n);
    await pay('gamma-bank', 'beta-mobile', 30n);
    const closed = await close.execute({ trigger: 'OPERATOR' });
    const settled = await settle.execute(closed.id);
    expect(settled.status).toBe('SETTLED');
    for (const b of await w.cycles.balancesOf(closed.id))
      expect(await w.ledger.getBalance(b.blnkBalanceId)).toBe(0n);
    expect(await w.ledger.getBalance(`@settlement-${closed.id}`)).toBe(0n);
    expect(
      [...w.payments.rows.values()].every((p) => p.status === 'SETTLED'),
    ).toBe(true);
    expect(await codeOf(settle.execute(closed.id))).toBe('INVALID_TRANSITION');
  });
});
