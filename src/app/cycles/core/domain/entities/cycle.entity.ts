import { DomainError } from '@vendor/domain';

export type CycleStatus = 'PENDING' | 'OPEN' | 'CLOSING' | 'CLOSED' | 'SETTLED';
export type ClosingStep =
  | 'SWITCHED'
  | 'ORPHANS_RESOLVED'
  | 'LIMITS_RELEASED'
  | 'RECONCILED'
  | 'FILE_EMITTED';
export const CLOSING_STEPS: ClosingStep[] = [
  'SWITCHED',
  'ORPHANS_RESOLVED',
  'LIMITS_RELEASED',
  'RECONCILED',
  'FILE_EMITTED',
];

export type CycleProps = {
  id: string;
  seq: number;
  status: CycleStatus;
  closingStep?: ClosingStep;
  openedAt?: Date;
  closingStartedAt?: Date;
  closedAt?: Date;
  settledAt?: Date;
};

/** Cycle de compensation : PENDING → OPEN → CLOSING → CLOSED → SETTLED. */
export class Cycle {
  private constructor(private props: CycleProps) {}

  static create(id: string, seq: number): Cycle {
    return new Cycle({ id, seq, status: 'PENDING' });
  }

  static restore(props: CycleProps): Cycle {
    return new Cycle({ ...props });
  }

  get id() {
    return this.props.id;
  }
  get seq() {
    return this.props.seq;
  }
  get status() {
    return this.props.status;
  }
  get closingStep() {
    return this.props.closingStep;
  }
  get openedAt() {
    return this.props.openedAt;
  }
  get closingStartedAt() {
    return this.props.closingStartedAt;
  }
  get closedAt() {
    return this.props.closedAt;
  }
  get settledAt() {
    return this.props.settledAt;
  }

  open(at: Date): void {
    this.transition('PENDING', 'OPEN');
    this.props.openedAt = at;
  }

  startClosing(at: Date): void {
    this.transition('OPEN', 'CLOSING');
    this.props.closingStartedAt = at;
  }

  markStep(step: ClosingStep): void {
    if (this.props.status !== 'CLOSING')
      throw new DomainError(
        'INVALID_TRANSITION',
        `cannot record ${step} on a ${this.props.status} cycle`,
      );
    this.props.closingStep = step;
  }

  /**
   * Vrai si l'étape de clôture `step` est déjà faite (utile pour reprendre
   * après un crash).
   */
  hasPassed(step: ClosingStep): boolean {
    if (!this.props.closingStep) return false;
    return (
      CLOSING_STEPS.indexOf(this.props.closingStep) >=
      CLOSING_STEPS.indexOf(step)
    );
  }

  close(at: Date): void {
    this.transition('CLOSING', 'CLOSED');
    this.props.closedAt = at;
  }

  settle(at: Date): void {
    this.transition('CLOSED', 'SETTLED');
    this.props.settledAt = at;
  }

  toProps(): CycleProps {
    return { ...this.props };
  }

  private transition(from: CycleStatus, to: CycleStatus): void {
    if (this.props.status !== from) {
      throw new DomainError(
        'INVALID_TRANSITION',
        `cycle ${this.props.seq}: ${this.props.status} → ${to} not allowed`,
      );
    }
    this.props.status = to;
  }
}
