import { DomainError } from '@vendor/domain';
import { paymentsWorld } from '@tests/fakes/payments-world';
import { GetPositionService } from './get-position.service';

describe('GetPositionService.all', () => {
  it('donne le solde de chaque participant dans le cycle ouvert, et la somme des positions nettes vaut zéro', async () => {
    const w = await paymentsWorld();
    const alpha = (await w.cycles.balanceOf(w.cycle.id, 'id-alpha-pay'))!;
    const beta = (await w.cycles.balanceOf(w.cycle.id, 'id-beta-mobile'))!;
    await w.ledger.transfer({
      reference: 'p1',
      amount: 300_000n,
      source: alpha.blnkBalanceId,
      destination: beta.blnkBalanceId,
      allowOverdraft: false,
      metadata: {},
    });

    const all = await new GetPositionService(w.cycles, w.ledger).all();

    expect(all.cycle).toBe(1);
    expect(all.totalNet).toBe('0');
    expect(all.items.map((i) => i.participant)).toEqual([
      'alpha-pay',
      'beta-mobile',
      'delta-wallet',
      'gamma-bank',
    ]);
    expect(all.items[0]).toEqual({
      participant: 'alpha-pay',
      limit: '1000000',
      net: '-300000',
      available: '700000',
    });
    expect(all.items[1]).toEqual({
      participant: 'beta-mobile',
      limit: '1000000',
      net: '300000',
      available: '1300000',
    });
  });

  it("refuse avec CYCLE_CLOSED quand aucun cycle n'est ouvert", async () => {
    const w = await paymentsWorld();
    w.cycles.findOpen = async () => null;
    await expect(
      new GetPositionService(w.cycles, w.ledger).all(),
    ).rejects.toMatchObject(new DomainError('CYCLE_CLOSED', 'no open cycle'));
  });
});
