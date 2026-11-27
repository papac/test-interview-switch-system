import { InMemoryLedger } from '../../../../test/fakes/in-memory-ledger';
import { FixedClock } from '../../../shared/kernel';
import { InMemoryCycleRepository, InMemoryParticipants, participant } from '../../../../test/fakes/in-memory-cycles';
import { ProvisionCycleUseCase } from './provision-cycle.use-case';
import { EnsureOpenCycleUseCase } from './ensure-open-cycle.use-case';

describe('ProvisionCycleUseCase', () => {
  const setup = () => {
    const ledger = new InMemoryLedger();
    const cycles = new InMemoryCycleRepository();
    const participants = new InMemoryParticipants([participant('alpha-pay'), participant('beta-mobile'), participant('gamma-bank')]);
    const clock = new FixedClock(new Date('2026-11-27T08:00:00Z'));
    const provision = new ProvisionCycleUseCase(cycles, participants, ledger, clock, 'switch-positions');
    return { ledger, cycles, participants, provision, clock };
  };

  it('creates one balance per active participant credited with its exposure limit', async () => {
    const { ledger, cycles, provision } = setup();
    const cycle = await provision.execute();
    expect(cycle.status).toBe('PENDING');
    const balances = await cycles.balancesOf(cycle.id);
    expect(balances.map((b) => b.participantCode).sort()).toEqual(['alpha-pay', 'beta-mobile', 'gamma-bank']);
    for (const b of balances) {
      expect(await ledger.getBalance(b.blnkBalanceId)).toBe(1_000_000n);
      expect(b.grantedLimit).toBe(1_000_000n);
    }
    expect(ledger.references_().sort()).toEqual(
      ['alpha-pay', 'beta-mobile', 'gamma-bank'].map((c) => `limit:${cycle.id}:${c}`).sort(),
    );
    expect(ledger.transfers.every((t) => t.source === '@limits' && t.allowOverdraft)).toBe(true);
  });

  it('is idempotent when re-run on the same pending cycle', async () => {
    const { ledger, provision } = setup();
    const first = await provision.execute();
    const second = await provision.execute();
    expect(second.id).toBe(first.id);
    expect(ledger.transfers).toHaveLength(3);
  });

  it('skips suspended participants', async () => {
    const { cycles, participants, provision } = setup();
    (await participants.findByCode('gamma-bank'))!.suspend();
    const cycle = await provision.execute();
    expect((await cycles.balancesOf(cycle.id)).map((b) => b.participantCode).sort()).toEqual(['alpha-pay', 'beta-mobile']);
  });
});

describe('EnsureOpenCycleUseCase', () => {
  it('opens a first cycle when none is open, then reuses it', async () => {
    const ledger = new InMemoryLedger();
    const cycles = new InMemoryCycleRepository();
    const participants = new InMemoryParticipants([participant('alpha-pay')]);
    const clock = new FixedClock(new Date('2026-11-27T08:00:00Z'));
    const ensure = new EnsureOpenCycleUseCase(cycles, new ProvisionCycleUseCase(cycles, participants, ledger, clock, 'l'), clock);
    const c1 = await ensure.execute();
    expect(c1.status).toBe('OPEN');
    expect(c1.seq).toBe(1);
    const c2 = await ensure.execute();
    expect(c2.id).toBe(c1.id);
  });
});
