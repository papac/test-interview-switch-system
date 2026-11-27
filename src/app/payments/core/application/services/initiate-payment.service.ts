import type { Principal } from '@app/auth';
import type { CycleGate } from '@app/cycles';
import type { Outbox } from '@app/notifications';
import type { ParticipantDirectory } from '@app/participants';
import {
  Clock,
  Currency,
  DomainError,
  newId,
  paymentReference,
} from '@vendor/domain';
import {
  FeatureFlags,
  LoggerPort,
  TransactionRunner,
} from '@vendor/domain/ports';
import {
  PartyDetails,
  Payment,
  PaymentType,
} from '../../domain/entities/payment.entity';
import { PaymentRepository } from '../ports/payment-repository.port';
import { paymentEvent } from './payment-events';
import { ResolvePendingPaymentService } from './resolve-pending-payment.service';

export type InitiatePaymentInput = {
  principal: Principal;
  receiverCode: string;
  amount: bigint;
  type: PaymentType;
  externalRef?: string;
  payer?: PartyDetails;
  payee?: PartyDetails;
  idempotencyKey: string;
  requestHash: string;
};

export type PaymentOutcome = 'ACCEPTED' | 'REJECTED' | 'PENDING';
export type InitiatePaymentResult = {
  outcome: PaymentOutcome;
  payment: Payment;
};

const IDEMPOTENT_WAIT_MS = 5_000;
const POLL_MS = 50;

/**
 * Accepte ou refuse un paiement en temps réel.
 * Tx1 : enregistre le paiement en RECEIVED, rattaché au cycle ouvert.
 * Tx2 : ResolvePendingPaymentService l'écrit dans Blnk, qui accepte ou refuse
 * selon la limite.
 * Si la même requête revient (même clé d'idempotence, même corps), on renvoie
 * le même résultat sans rien refaire.
 */
export class InitiatePaymentService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly participants: ParticipantDirectory,
    private readonly gate: CycleGate,
    private readonly outbox: Outbox,
    private readonly flags: FeatureFlags,
    private readonly resolve: ResolvePendingPaymentService,
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly logger: LoggerPort,
  ) {}

  async execute(input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
    if (input.principal.kind !== 'participant')
      throw new DomainError('FORBIDDEN', 'participant route');
    const senderId = input.principal.participantId;

    const replay = await this.replayIfKnown(senderId, input);
    if (replay) return replay;

    const sender = await this.participants.findById(senderId);
    if (!sender || !sender.canSend())
      throw new DomainError('FORBIDDEN', 'sender cannot send');
    if (input.receiverCode === sender.code)
      throw new DomainError(
        'INVALID_RECEIVER',
        'sender and receiver must differ',
      );
    if (
      input.type === 'MERCHANT' &&
      !this.flags.isEnabled('payment-type.merchant', {
        participantCode: sender.code,
      })
    ) {
      throw new DomainError(
        'FEATURE_DISABLED',
        'payment type MERCHANT is not enabled for this participant',
      );
    }
    if (
      sender.onboardingGated &&
      !this.flags.isEnabled('participant.onboarding', {
        participantCode: sender.code,
      })
    ) {
      throw new DomainError(
        'FEATURE_DISABLED',
        'participant onboarding is not enabled',
      );
    }
    const receiver = await this.participants.findByCode(input.receiverCode);
    const receiverAvailable = receiver !== null && receiver.status === 'ACTIVE';

    // Tx1 : enregistrer le paiement.
    const inserted = await this.gate.withCycle(
      'OPEN',
      ['OPEN'],
      async (cycle) => {
        const now = this.clock.now();
        const payment = Payment.receive({
          id: newId(),
          reference: paymentReference(
            await this.payments.nextReferenceSeq(),
            now,
          ),
          senderId,
          senderCode: sender.code,
          receiverId: receiver?.id ?? null,
          receiverCode: input.receiverCode,
          amount: input.amount,
          currency: 'XOF' as Currency,
          type: input.type,
          cycleId: cycle.id,
          idempotencyKey: input.idempotencyKey,
          requestHash: input.requestHash,
          externalRef: input.externalRef,
          payer: input.payer,
          payee: input.payee,
          createdAt: now,
        });
        this.logger.bindContext({
          payment_ref: payment.reference,
          cycle: String(cycle.seq),
        });
        if (!receiverAvailable) payment.reject('RECEIVER_UNAVAILABLE', now);
        if ((await this.payments.insert(payment)) === 'CONFLICT') return null;
        this.logger.info('payment.received', {
          amount: input.amount.toString(),
          type: input.type,
          receiver: input.receiverCode,
        });
        if (!receiverAvailable)
          await this.outbox.enqueue([
            paymentEvent('payment.rejected', payment, senderId),
          ]);
        return payment;
      },
    );
    if (!inserted) return (await this.replayIfKnown(senderId, input))!;
    if (inserted.status === 'REJECTED')
      return { outcome: 'REJECTED', payment: inserted };

    // Tx2 : écrire le paiement dans Blnk.
    return this.toResult(await this.resolve.execute(inserted.id, ['OPEN']));
  }

  private async replayIfKnown(
    senderId: string,
    input: InitiatePaymentInput,
  ): Promise<InitiatePaymentResult | null> {
    const existing = await this.payments.findByIdempotency(
      senderId,
      input.idempotencyKey,
    );
    if (!existing) return null;
    if (existing.requestHash !== input.requestHash) {
      throw new DomainError(
        'IDEMPOTENCY_CONFLICT',
        'idempotency key already used for a different request',
      );
    }
    this.logger.bindContext({ payment_ref: existing.reference });
    this.logger.info('payment.replayed', { idempotent: true });
    return this.toResult(await this.awaitSettled(existing.id));
  }

  /**
   * Si la même requête arrive pendant que l'originale est encore traitée, on
   * attend son résultat.
   */
  private async awaitSettled(id: string): Promise<Payment> {
    let p = (await this.runner.run(() => this.payments.findById(id, 'share')))!;
    const deadline = Date.now() + IDEMPOTENT_WAIT_MS;
    while (p.status === 'RECEIVED' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      p = (await this.payments.findById(id))!;
    }
    return p;
  }

  private toResult(p: Payment): InitiatePaymentResult {
    const outcome: PaymentOutcome =
      p.status === 'RECEIVED'
        ? 'PENDING'
        : p.status === 'REJECTED' || p.status === 'FAILED'
          ? 'REJECTED'
          : 'ACCEPTED';
    return { outcome, payment: p };
  }
}
