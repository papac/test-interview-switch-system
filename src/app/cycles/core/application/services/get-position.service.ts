import { DomainError } from '@vendor/domain';
import { LedgerPort } from '@vendor/domain/ports';
import type { ParticipantDirectory } from '@app/participants';
import { CycleRepository } from '../ports/cycle-repository.port';

export type PositionView = {
  cycle: number;
  limit: string;
  net: string;
  available: string;
};

export type AllPositionsView = {
  cycle: number;
  items: ({ participant: string } & Omit<PositionView, 'cycle'>)[];
  /** Somme des positions nettes : toujours 0 (ce que l'un reçoit, un autre l'a envoyé). */
  totalNet: string;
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

  /** Solde de chaque participant dans le cycle ouvert (back-office). */
  async all(): Promise<AllPositionsView> {
    const cycle = await this.cycles.findOpen();
    if (!cycle) throw new DomainError('CYCLE_CLOSED', 'no open cycle');
    const balances = await this.cycles.balancesOf(cycle.id);
    const items = await Promise.all(
      balances.map(async (b) => {
        const available = await this.ledger.getBalance(b.blnkBalanceId);
        return {
          participant: b.participantCode,
          limit: b.grantedLimit,
          net: available - b.grantedLimit,
          available,
        };
      }),
    );
    items.sort((a, b) => a.participant.localeCompare(b.participant));
    return {
      cycle: cycle.seq,
      items: items.map((i) => ({
        participant: i.participant,
        limit: i.limit.toString(),
        net: i.net.toString(),
        available: i.available.toString(),
      })),
      totalNet: items.reduce((sum, i) => sum + i.net, 0n).toString(),
    };
  }
}

/** Solde d'un participant désigné par son code (back-office). */
export class GetParticipantPositionService {
  constructor(
    private readonly participants: ParticipantDirectory,
    private readonly positions: GetPositionService,
  ) {}

  async execute(code: string): Promise<{ participant: string } & PositionView> {
    const p = await this.participants.findByCode(code);
    if (!p) throw new DomainError('NOT_FOUND', `participant ${code} not found`);
    return { participant: p.code, ...(await this.positions.execute(p.id)) };
  }
}
