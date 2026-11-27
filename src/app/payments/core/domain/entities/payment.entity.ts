import { Currency, DomainError } from '@vendor/domain';

export type PaymentStatus =
  | 'RECEIVED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'FAILED'
  | 'CANCELLED'
  | 'CLEARED'
  | 'SETTLED';
export type PaymentType = 'TRANSFER' | 'MERCHANT';
export type PartyDetails = { name?: string; phone?: string; account?: string };

export type PaymentProps = {
  id: string;
  reference: string;
  senderId: string;
  senderCode: string;
  receiverId: string | null;
  receiverCode: string;
  amount: bigint;
  currency: Currency;
  type: PaymentType;
  status: PaymentStatus;
  cycleId: string;
  idempotencyKey: string;
  requestHash: string;
  externalRef?: string;
  ledgerTxnId?: string;
  cancelLedgerTxnId?: string;
  rejectionReason?: string;
  payer?: PartyDetails;
  payee?: PartyDetails;
  createdAt: Date;
  updatedAt: Date;
};

export type StatusTransition = {
  from: PaymentStatus | null;
  to: PaymentStatus;
  at: Date;
};

const ALLOWED: Record<PaymentStatus, PaymentStatus[]> = {
  RECEIVED: ['ACCEPTED', 'REJECTED', 'FAILED'],
  ACCEPTED: ['CANCELLED', 'CLEARED'],
  CLEARED: ['SETTLED'],
  REJECTED: [],
  FAILED: [],
  CANCELLED: [],
  SETTLED: [],
};

/**
 * Paiement : RECEIVED → ACCEPTED, REJECTED ou FAILED. Ensuite, ACCEPTED →
 * CANCELLED (tant que le cycle est ouvert), ou ACCEPTED → CLEARED (cycle
 * clôturé) → SETTLED (cycle réglé).
 */
export class Payment {
  private transitions: StatusTransition[] = [];

  private constructor(private props: PaymentProps) {}

  static receive(p: Omit<PaymentProps, 'status' | 'updatedAt'>): Payment {
    const payment = new Payment({
      ...p,
      status: 'RECEIVED',
      updatedAt: p.createdAt,
    });
    payment.transitions.push({ from: null, to: 'RECEIVED', at: p.createdAt });
    return payment;
  }

  static restore(props: PaymentProps): Payment {
    return new Payment({ ...props });
  }

  get id() {
    return this.props.id;
  }
  get reference() {
    return this.props.reference;
  }
  get senderId() {
    return this.props.senderId;
  }
  get senderCode() {
    return this.props.senderCode;
  }
  get receiverId() {
    return this.props.receiverId;
  }
  get receiverCode() {
    return this.props.receiverCode;
  }
  get amount() {
    return this.props.amount;
  }
  get currency() {
    return this.props.currency;
  }
  get type() {
    return this.props.type;
  }
  get status() {
    return this.props.status;
  }
  get cycleId() {
    return this.props.cycleId;
  }
  get idempotencyKey() {
    return this.props.idempotencyKey;
  }
  get requestHash() {
    return this.props.requestHash;
  }
  get rejectionReason() {
    return this.props.rejectionReason;
  }
  get ledgerTxnId() {
    return this.props.ledgerTxnId;
  }
  get createdAt() {
    return this.props.createdAt;
  }

  accept(ledgerTxnId: string | undefined, at: Date): void {
    this.move('ACCEPTED', at);
    this.props.ledgerTxnId = ledgerTxnId ?? this.props.ledgerTxnId;
  }

  reject(reason: string, at: Date): void {
    this.move('REJECTED', at);
    this.props.rejectionReason = reason;
  }

  fail(reason: string, at: Date): void {
    this.move('FAILED', at);
    this.props.rejectionReason = reason;
  }

  cancel(cancelLedgerTxnId: string | undefined, at: Date): void {
    this.move('CANCELLED', at);
    this.props.cancelLedgerTxnId =
      cancelLedgerTxnId ?? this.props.cancelLedgerTxnId;
  }

  clear(at: Date): void {
    this.move('CLEARED', at);
  }

  settle(at: Date): void {
    this.move('SETTLED', at);
  }

  /**
   * Changements de statut depuis le dernier appel (enregistrés dans
   * l'historique avec le paiement).
   */
  pullTransitions(): StatusTransition[] {
    const t = this.transitions;
    this.transitions = [];
    return t;
  }

  toProps(): PaymentProps {
    return { ...this.props };
  }

  private move(to: PaymentStatus, at: Date): void {
    const from = this.props.status;
    if (!ALLOWED[from].includes(to))
      throw new DomainError(
        'INVALID_TRANSITION',
        `payment ${this.props.reference}: ${from} → ${to} not allowed`,
      );
    this.props.status = to;
    this.props.updatedAt = at;
    this.transitions.push({ from, to, at });
  }
}
