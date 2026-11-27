import { InMemoryLedger } from '@tests/fakes/in-memory-ledger';
import { FixedClock } from '@vendor/domain';
import {
  InMemoryCycleRepository,
  InMemoryParticipants,
  participant,
} from '@tests/fakes/in-memory-cycles';
import { ProvisionCycleService } from './provision-cycle.service';
import { EnsureOpenCycleService } from './ensure-open-cycle.service';

describe('ProvisionCycleService', () => {
  const setup = () => {
    const ledger = new InMemoryLedger();
    const cycles = new InMemoryCycleRepository();
    const participants = new InMemoryParticipants([
      participant('alpha-pay'),
      participant('beta-mobile'),
      participant('gamma-bank'),
    ]);
    const clock = new FixedClock(new Date('2026-11-27T08:00:00Z'));
    const provision = new ProvisionCycleService(
      cycles,
      participants,
      ledger,
      clock,
      'switch-positions',
    );
    return { ledger, cycles, participants, provision, clock };
  };

  it('creates one balance per active participant credited with its exposure limit', async () => {
    const { ledger, cycles, provision } = setup();
    const cycle = await provision.execute();
    expect(cycle.status).toBe('PENDING');
    const balances = await cycles.balancesOf(cycle.id);
    expect(balances.map((b) => b.participantCode).sort()).toEqual([
      'alpha-pay',
      'beta-mobile',
      'gamma-bank',
    ]);
    for (const b of balances) {
      expect(await ledger.getBalance(b.blnkBalanceId)).toBe(1_000_000n);
      expect(b.grantedLimit).toBe(1_000_000n);
    }
    expect(ledger.references_().sort()).toEqual(
      ['alpha-pay', 'beta-mobile', 'gamma-bank']
        .map((c) => `limit:${cycle.id}:${c}`)
        .sort(),
    );
    expect(
      ledger.transfers.every((t) => t.source === '@limits' && t.allowOverdraft),
    ).toBe(true);
  });

  it('is idempotent when re-run on the same pending cycle', async () => {
    const { ledger, provision } = setup();
    const first = await provision.execute();
    const second = await provision.execute();
    expect(second.id).toBe(first.id);
    expect(ledger.transfers).toHaveLength(3);
  });

  it('grants the limit to the balance actually recorded when a concurrent run recorded another one first', async () => {
    const { ledger, cycles, provision } = setup();
    const original = cycles.saveBalance.bind(cycles);
    let raced = false;
    cycles.saveBalance = async (b) => {
      if (!raced && b.participantCode === 'alpha-pay') {
        raced = true;
        await original({ ...b, blnkBalanceId: 'bln-winner' });
      }
      await original(b);
    };
    const cycle = await provision.execute();
    expect(
      (await cycles.balanceOf(cycle.id, 'id-alpha-pay'))!.blnkBalanceId,
    ).toBe('bln-winner');
    expect(await ledger.getBalance('bln-winner')).toBe(1_000_000n);
  });

  it('skips suspended participants', async () => {
    const { cycles, participants, provision } = setup();
    (await participants.findByCode('gamma-bank'))!.suspend();
    const cycle = await provision.execute();
    expect(
      (await cycles.balancesOf(cycle.id)).map((b) => b.participantCode).sort(),
    ).toEqual(['alpha-pay', 'beta-mobile']);
  });
});

describe('EnsureOpenCycleService', () => {
  it('opens a first cycle when none is open, then reuses it', async () => {
    const ledger = new InMemoryLedger();
    const cycles = new InMemoryCycleRepository();
    const participants = new InMemoryParticipants([participant('alpha-pay')]);
    const clock = new FixedClock(new Date('2026-11-27T08:00:00Z'));
    const ensure = new EnsureOpenCycleService(
      cycles,
      new ProvisionCycleService(cycles, participants, ledger, clock, 'l'),
      clock,
    );
    const c1 = await ensure.execute();
    expect(c1.status).toBe('OPEN');
    expect(c1.seq).toBe(1);
    const c2 = await ensure.execute();
    expect(c2.id).toBe(c1.id);
  });
});
