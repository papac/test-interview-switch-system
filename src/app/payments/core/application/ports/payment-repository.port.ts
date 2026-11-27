import { Payment, PaymentStatus } from '../../domain/entities/payment.entity';

export type PaymentFilter = {
  participantId: string;
  cycleId?: string;
  status?: PaymentStatus;
  limit: number;
};

export interface PaymentRepository {
  nextReferenceSeq(): Promise<number>;
  /** Insère le paiement ; `CONFLICT` si (émetteur, clé d'idempotence) existe déjà. */
  insert(p: Payment): Promise<'INSERTED' | 'CONFLICT'>;
  findByIdempotency(senderId: string, key: string): Promise<Payment | null>;
  findById(id: string, lock?: 'update' | 'share'): Promise<Payment | null>;
  findByReference(reference: string): Promise<Payment | null>;
  save(p: Payment): Promise<void>;
  list(filter: PaymentFilter): Promise<Payment[]>;
  findStaleReceived(olderThan: Date, cycleId?: string): Promise<Payment[]>;
  listByCycle(cycleId: string, statuses: PaymentStatus[]): Promise<Payment[]>;
  /** Fait passer en masse les paiements d'un cycle d'un statut à l'autre (clôture, règlement), historique compris. */
  markCycle(
    cycleId: string,
    from: PaymentStatus,
    to: 'CLEARED' | 'SETTLED',
    at: Date,
  ): Promise<number>;
}

export const PAYMENT_REPOSITORY = Symbol('PAYMENT_REPOSITORY');
