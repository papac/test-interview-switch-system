import { AuditEntry, AuditRecorder, Principal } from '@app/auth';
import {
  Cycle,
  CycleGate,
  CycleStatus,
  ProvisionCycleService,
} from '@app/cycles';
import {
  SettlementFileStore,
  SettlementFormat,
} from '@app/cycles/core/application/ports/settlement-file-store.port';
import type { NewEvent, Outbox } from '@app/notifications';
import {
  Payment,
  PaymentStatus,
} from '@app/payments/core/domain/entities/payment.entity';
import {
  PaymentFilter,
  PaymentRepository,
} from '@app/payments/core/application/ports/payment-repository.port';
import { DomainError, FixedClock } from '@vendor/domain';
import { FeatureFlags, FlagName, LoggerPort } from '@vendor/domain/ports';
import {
  InMemoryCycleRepository,
  InMemoryParticipants,
  participant,
} from './in-memory-cycles';
import { InMemoryLedger } from './in-memory-ledger';

export class InMemoryPaymentRepository implements PaymentRepository {
  readonly rows = new Map<string, Payment>();
  private seq = 0;
  async nextReferenceSeq() {
    return ++this.seq;
  }
  async insert(p: Payment) {
    const dup = [...this.rows.values()].find(
      (x) => x.senderId === p.senderId && x.idempotencyKey === p.idempotencyKey,
    );
    if (dup) return 'CONFLICT' as const;
    p.pullTransitions();
    this.rows.set(p.id, Payment.restore(p.toProps()));
    return 'INSERTED' as const;
  }
  async findByIdempotency(senderId: string, key: string) {
    const p = [...this.rows.values()].find(
      (x) => x.senderId === senderId && x.idempotencyKey === key,
    );
    return p ? Payment.restore(p.toProps()) : null;
  }
  async findById(id: string) {
    const p = this.rows.get(id);
    return p ? Payment.restore(p.toProps()) : null;
  }
  async findByReference(reference: string) {
    const p = [...this.rows.values()].find((x) => x.reference === reference);
    return p ? Payment.restore(p.toProps()) : null;
  }
  async save(p: Payment) {
    p.pullTransitions();
    this.rows.set(p.id, Payment.restore(p.toProps()));
  }
  async list(f: PaymentFilter) {
    return [...this.rows.values()]
      .filter(
        (p) =>
          p.senderId === f.participantId || p.receiverId === f.participantId,
      )
      .slice(0, f.limit);
  }
  async findStaleReceived(olderThan: Date, cycleId?: string) {
    return [...this.rows.values()].filter(
      (p) =>
        p.status === 'RECEIVED' &&
        p.createdAt <= olderThan &&
        (!cycleId || p.cycleId === cycleId),
    );
  }
  async listByCycle(cycleId: string, statuses: PaymentStatus[]) {
    return [...this.rows.values()].filter(
      (p) => p.cycleId === cycleId && statuses.includes(p.status),
    );
  }
  async markCycle(
    cycleId: string,
    from: PaymentStatus,
    to: 'CLEARED' | 'SETTLED',
    at: Date,
  ) {
    let n = 0;
    for (const p of this.rows.values()) {
      if (p.cycleId !== cycleId || p.status !== from) continue;
      to === 'CLEARED' ? p.clear(at) : p.settle(at);
      p.pullTransitions();
      n++;
    }
    return n;
  }
}

export class InMemorySettlementFiles implements SettlementFileStore {
  private readonly files = new Map<
    string,
    { content: string; sha256: string }
  >();
  async save(
    cycleId: string,
    format: SettlementFormat,
    content: string,
    sha256: string,
  ) {
    if (!this.files.has(`${cycleId}:${format}`))
      this.files.set(`${cycleId}:${format}`, { content, sha256 });
  }
  async find(cycleId: string, format: SettlementFormat) {
    return this.get(cycleId, format) ?? null;
  }
  get(cycleId: string, format: SettlementFormat) {
    return this.files.get(`${cycleId}:${format}`);
  }
}

export class InMemoryOutbox implements Outbox {
  readonly events: NewEvent[] = [];
  async enqueue(events: NewEvent[]) {
    this.events.push(...events);
  }
}

/**
 * Verrou de cycle sans base de données : vérifie seulement que le statut est
 * autorisé.
 */
export class FakeCycleGate implements CycleGate {
  constructor(private readonly cycles: InMemoryCycleRepository) {}
  async withCycle<T>(
    cycleId: string | 'OPEN',
    allowed: CycleStatus[],
    fn: (c: Cycle) => Promise<T>,
  ): Promise<T> {
    const c =
      cycleId === 'OPEN'
        ? await this.cycles.findOpen()
        : await this.cycles.findById(cycleId);
    if (!c || !allowed.includes(c.status))
      throw new DomainError('CYCLE_CLOSED');
    return fn(c);
  }
  async withExclusiveCycle<T>(
    cycleId: string,
    fn: (c: Cycle) => Promise<T>,
  ): Promise<T> {
    return fn((await this.cycles.findById(cycleId))!);
  }
}

export class StaticFlags implements FeatureFlags {
  constructor(public enabled: Partial<Record<FlagName, string[]>> = {}) {}
  isEnabled(flag: FlagName, ctx: { participantCode: string }) {
    return (this.enabled[flag] ?? []).includes(ctx.participantCode);
  }
}

export class RecordingAudit implements AuditRecorder {
  readonly entries: AuditEntry[] = [];
  async record(e: AuditEntry) {
    this.entries.push(e);
  }
}

export class RecordingLogger implements LoggerPort {
  readonly lines: {
    level: string;
    msg: string;
    fields?: Record<string, unknown>;
  }[] = [];
  info(msg: string, fields?: Record<string, unknown>) {
    this.lines.push({ level: 'info', msg, fields });
  }
  warn(msg: string, fields?: Record<string, unknown>) {
    this.lines.push({ level: 'warn', msg, fields });
  }
  bindContext() {}
}

export function principalOf(code: string): Principal {
  return {
    kind: 'participant',
    participantId: `id-${code}`,
    participantCode: code,
    clientId: code,
    roles: ['payments:send', 'payments:cancel', 'payments:read'],
  };
}

/**
 * Données de test : 3 participants (plus delta-wallet, soumis au flag
 * d'onboarding), un cycle ouvert, limites de 1 000 000.
 */
export async function paymentsWorld() {
  const clock = new FixedClock(new Date('2026-11-27T10:00:00Z'));
  const ledger = new InMemoryLedger();
  const cycles = new InMemoryCycleRepository();
  const participants = new InMemoryParticipants([
    participant('alpha-pay'),
    participant('beta-mobile'),
    participant('gamma-bank'),
    participant('delta-wallet', { onboardingGated: true }),
  ]);
  const cycle = await new ProvisionCycleService(
    cycles,
    participants,
    ledger,
    clock,
    'test',
  ).execute();
  cycle.open(clock.now());
  await cycles.save(cycle);
  const balanceOf = async (code: string) =>
    ledger.getBalance(
      (await cycles.balanceOf(cycle.id, `id-${code}`))!.blnkBalanceId,
    );
  return {
    clock,
    ledger,
    cycles,
    participants,
    cycle,
    balanceOf,
    payments: new InMemoryPaymentRepository(),
    outbox: new InMemoryOutbox(),
    gate: new FakeCycleGate(cycles),
    flags: new StaticFlags({ 'payment-type.merchant': ['alpha-pay'] }),
    audit: new RecordingAudit(),
    logger: new RecordingLogger(),
    runner: { run: <T>(fn: () => Promise<T>) => fn() },
  };
}

/**
 * Verrou de clôture en mémoire : une seule clôture à la fois, les autres sont
 * refusées tout de suite.
 */
export class InMemoryCloseLock {
  private held = false;
  async withCloseLock<T>(fn: () => Promise<T>): Promise<T> {
    if (this.held)
      throw new DomainError('CYCLE_CLOSED', 'a close is already running');
    this.held = true;
    try {
      return await fn();
    } finally {
      this.held = false;
    }
  }
}
