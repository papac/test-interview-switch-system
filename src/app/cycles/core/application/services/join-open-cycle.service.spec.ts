import { paymentsWorld } from '@tests/fakes/payments-world';
import { participant } from '@tests/fakes/in-memory-cycles';
import { ProvisionCycleService } from './provision-cycle.service';
import { JoinOpenCycleService } from './join-open-cycle.service';

async function setup() {
  const w = await paymentsWorld();
  const provision = new ProvisionCycleService(
    w.cycles,
    w.participants,
    w.ledger,
    w.clock,
    'test',
  );
  const join = new JoinOpenCycleService(
    w.cycles,
    w.gate,
    w.participants,
    provision,
  );
  await w.participants.save(
    participant('epsilon-pay', { exposureLimit: 300_000n }),
  );
  return { w, join };
}

describe('JoinOpenCycleService', () => {
  it('donne au nouveau participant un solde crédité de sa limite dans le cycle ouvert', async () => {
    const { w, join } = await setup();

    expect(await join.execute('epsilon-pay')).toEqual({
      cycle: 1,
      joined: true,
    });

    const b = (await w.cycles.balanceOf(w.cycle.id, 'id-epsilon-pay'))!;
    expect(b.grantedLimit).toBe(300_000n);
    expect(await w.ledger.getBalance(b.blnkBalanceId)).toBe(300_000n);
  });

  it('peut être rejoué : un seul solde, une seule écriture de limite', async () => {
    const { w, join } = await setup();
    await join.execute('epsilon-pay');
    expect(await join.execute('epsilon-pay')).toEqual({
      cycle: 1,
      joined: false,
    });
    const b = (await w.cycles.balanceOf(w.cycle.id, 'id-epsilon-pay'))!;
    expect(await w.ledger.getBalance(b.blnkBalanceId)).toBe(300_000n);
  });

  it('crée aussi le solde dans le cycle suivant s’il est déjà préparé', async () => {
    const { w, join } = await setup();
    const provision = new ProvisionCycleService(
      w.cycles,
      w.participants,
      w.ledger,
      w.clock,
      'test',
    );
    await w.participants.save(participant('zeta-pay', { status: 'SUSPENDED' }));
    const next = await provision.execute();
    expect(await w.cycles.balanceOf(next.id, 'id-zeta-pay')).toBeNull();

    const zeta = (await w.participants.findByCode('zeta-pay'))!;
    zeta.reactivate();
    await w.participants.save(zeta);
    await join.execute('zeta-pay');

    expect(await w.cycles.balanceOf(next.id, 'id-zeta-pay')).not.toBeNull();
    expect(await w.cycles.balanceOf(w.cycle.id, 'id-zeta-pay')).not.toBeNull();
  });

  it('ne fait rien pour un participant suspendu', async () => {
    const { w, join } = await setup();
    const p = (await w.participants.findByCode('epsilon-pay'))!;
    p.suspend();
    await w.participants.save(p);
    expect(await join.execute('epsilon-pay')).toEqual({
      cycle: 1,
      joined: false,
    });
    expect(await w.cycles.balanceOf(w.cycle.id, 'id-epsilon-pay')).toBeNull();
  });
});
