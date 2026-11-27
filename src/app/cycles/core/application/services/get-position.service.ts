import { DomainError } from '@vendor/domain';
import { LedgerPort } from '@vendor/domain/ports';
import { CycleRepository } from '../ports/cycle-repository.port';

export type PositionView = {
  cycle: number;
  limit: string;
  net: string;
  available: string;
};

/**
 * Position d'un participant dans le cycle ouvert, lue dans Blnk (le switch ne
 * garde aucun solde). Disponible = solde du cycle ; position nette = disponible
 * − limite accordée.
 */
export class GetPositionService {
  constructor(
    private readonly cycles: CycleRepository,
    private readonly ledger: LedgerPort,
  ) {}

  async execute(participantId: string): Promise<PositionView> {
    const cycle = await this.cycles.findOpen();
    if (!cycle) throw new DomainError('CYCLE_CLOSED', 'no open cycle');
    const balance = await this.cycles.balanceOf(cycle.id, participantId);
    if (!balance)
      throw new DomainError(
        'NOT_FOUND',
        'participant has no position in the open cycle',
      );
    const available = await this.ledger.getBalance(balance.blnkBalanceId);
    return {
      cycle: cycle.seq,
      limit: balance.grantedLimit.toString(),
      net: (available - balance.grantedLimit).toString(),
      available: available.toString(),
    };
  }
}
