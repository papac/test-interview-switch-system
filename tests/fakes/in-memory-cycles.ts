import { Participant, ParticipantDirectory } from '@app/participants';
import { Cycle } from '@app/cycles/core/domain/entities/cycle.entity';
import {
  CycleBalance,
  CycleRepository,
} from '@app/cycles/core/application/ports/cycle-repository.port';

export function participant(
  code: string,
  overrides: Partial<Parameters<typeof Participant.restore>[0]> = {},
): Participant {
  return Participant.restore({
    id: `id-${code}`,
    code,
    name: code,
    type: 'FINTECH',
    keycloakClientId: code,
    status: 'ACTIVE',
    webhookUrl: `http://sim/webhooks/${code}`,
    jwksUrl: `http://sim/participants/${code}/jwks`,
    exposureLimit: 1_000_000n,
    onboardingGated: false,
    ...overrides,
  });
}

export class InMemoryParticipants implements ParticipantDirectory {
  private readonly byId = new Map<string, Participant>();
  constructor(list: Participant[]) {
    list.forEach((p) => this.byId.set(p.id, p));
  }
  async findByClientId(clientId: string) {
    return (
      [...this.byId.values()].find((p) => p.keycloakClientId === clientId) ??
      null
    );
  }
  async findByCode(code: string) {
    return [...this.byId.values()].find((p) => p.code === code) ?? null;
  }
  async findById(id: string) {
    return this.byId.get(id) ?? null;
  }
  async listActive() {
    return [...this.byId.values()].filter((p) => p.status === 'ACTIVE');
  }
  async listAll() {
    return [...this.byId.values()];
  }
  async save(p: Participant) {
    this.byId.set(p.id, p);
  }
}

export class InMemoryCycleRepository implements CycleRepository {
  readonly cycles = new Map<string, Cycle>();
  readonly balances: CycleBalance[] = [];

  private find(status: string) {
    const c = [...this.cycles.values()].find((x) => x.status === status);
    return c ? Cycle.restore(c.toProps()) : null;
  }
  async findOpen() {
    return this.find('OPEN');
  }
  async findClosing() {
    return this.find('CLOSING');
  }
  async findPending() {
    return this.find('PENDING');
  }
  async findById(id: string) {
    const c = this.cycles.get(id);
    return c ? Cycle.restore(c.toProps()) : null;
  }
  async list(limit: number) {
    return [...this.cycles.values()]
      .sort((a, b) => b.seq - a.seq)
      .slice(0, limit);
  }
  async nextSeq() {
    return Math.max(0, ...[...this.cycles.values()].map((c) => c.seq)) + 1;
  }
  async save(c: Cycle) {
    if (
      c.status === 'OPEN' &&
      [...this.cycles.values()].some(
        (x) => x.status === 'OPEN' && x.id !== c.id,
      )
    )
      throw new Error('cycles_one_open');
    this.cycles.set(c.id, Cycle.restore(c.toProps()));
  }
  async balancesOf(cycleId: string) {
    return this.balances
      .filter((b) => b.cycleId === cycleId)
      .map((b) => ({ ...b }));
  }
  async balanceOf(cycleId: string, participantId: string) {
    const b = this.balances.find(
      (x) => x.cycleId === cycleId && x.participantId === participantId,
    );
    return b ? { ...b } : null;
  }
  /**
   * Comme l'UPSERT de Postgres : une ligne existante garde son blnk_balance_id.
   */
  async saveBalance(b: CycleBalance) {
    const i = this.balances.findIndex(
      (x) => x.cycleId === b.cycleId && x.participantId === b.participantId,
    );
    if (i >= 0)
      this.balances[i] = {
        ...b,
        blnkBalanceId: this.balances[i]!.blnkBalanceId,
      };
    else this.balances.push({ ...b });
  }
}
