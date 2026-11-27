import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Schéma initial. Aucun solde n'est stocké ici : les positions sont dans Blnk.
 * `cycle_balances.granted_limit` est la limite accordée pour le cycle, copie de
 * l'écriture faite dans Blnk.
 */
export class Initial1764230400000 implements MigrationInterface {
  name = 'Initial1764230400000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE participants (
        id                  uuid PRIMARY KEY,
        code                text NOT NULL UNIQUE,
        name                text NOT NULL,
        type                text NOT NULL CHECK (type IN ('FINTECH', 'MMO', 'BANK')),
        keycloak_client_id  text NOT NULL UNIQUE,
        status              text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED')),
        webhook_url         text NOT NULL,
        jwks_url            text NOT NULL,
        exposure_limit      bigint NOT NULL CHECK (exposure_limit > 0),
        onboarding_gated    boolean NOT NULL DEFAULT false,
        blnk_identity_id    text,
        created_at          timestamptz NOT NULL DEFAULT now(),
        updated_at          timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE participant_event_seq (
        participant_id  uuid PRIMARY KEY REFERENCES participants(id),
        last_seq        bigint NOT NULL DEFAULT 0
      );

      CREATE TABLE cycles (
        id                  uuid PRIMARY KEY,
        seq                 integer NOT NULL UNIQUE,
        status              text NOT NULL CHECK (status IN ('PENDING', 'OPEN', 'CLOSING', 'CLOSED', 'SETTLED')),
        closing_step        text CHECK (closing_step IN ('SWITCHED', 'ORPHANS_RESOLVED', 'LIMITS_RELEASED', 'RECONCILED', 'FILE_EMITTED')),
        opened_at           timestamptz,
        closing_started_at  timestamptz,
        closed_at           timestamptz,
        settled_at          timestamptz,
        created_at          timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX cycles_one_open    ON cycles ((true)) WHERE status = 'OPEN';
      CREATE UNIQUE INDEX cycles_one_closing ON cycles ((true)) WHERE status = 'CLOSING';
      CREATE UNIQUE INDEX cycles_one_pending ON cycles ((true)) WHERE status = 'PENDING';

      CREATE TABLE cycle_balances (
        cycle_id             uuid NOT NULL REFERENCES cycles(id),
        participant_id       uuid NOT NULL REFERENCES participants(id),
        blnk_balance_id      text NOT NULL UNIQUE,
        granted_limit        bigint NOT NULL,
        limit_adjustments    integer NOT NULL DEFAULT 0,
        PRIMARY KEY (cycle_id, participant_id)
      );

      CREATE SEQUENCE payment_ref_seq;

      CREATE TABLE payments (
        id                    uuid PRIMARY KEY,
        reference             text NOT NULL UNIQUE,
        sender_id             uuid NOT NULL REFERENCES participants(id),
        receiver_id           uuid REFERENCES participants(id),
        receiver_code         text NOT NULL,
        amount                bigint NOT NULL CHECK (amount > 0),
        currency              text NOT NULL CHECK (currency = 'XOF'),
        type                  text NOT NULL CHECK (type IN ('TRANSFER', 'MERCHANT')),
        status                text NOT NULL CHECK (status IN ('RECEIVED', 'ACCEPTED', 'REJECTED', 'FAILED', 'CANCELLED', 'CLEARED', 'SETTLED')),
        cycle_id              uuid NOT NULL REFERENCES cycles(id),
        idempotency_key       text NOT NULL,
        request_hash          text NOT NULL,
        external_ref          text,
        ledger_txn_id         text,
        cancel_ledger_txn_id  text,
        rejection_reason      text,
        payer                 jsonb,
        payee                 jsonb,
        created_at            timestamptz NOT NULL DEFAULT now(),
        updated_at            timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT payments_sender_idempotency UNIQUE (sender_id, idempotency_key)
      );
      CREATE INDEX payments_status_created ON payments (status, created_at);
      CREATE INDEX payments_cycle ON payments (cycle_id, status);
      CREATE INDEX payments_receiver ON payments (receiver_id);

      CREATE TABLE payment_status_history (
        id           bigserial PRIMARY KEY,
        payment_id   uuid NOT NULL REFERENCES payments(id),
        from_status  text,
        to_status    text NOT NULL,
        at           timestamptz NOT NULL,
        trace_id     text
      );
      CREATE INDEX payment_status_history_payment ON payment_status_history (payment_id);

      CREATE TABLE outbox_events (
        id               uuid PRIMARY KEY,
        participant_id   uuid NOT NULL REFERENCES participants(id),
        seq              bigint NOT NULL,
        type             text NOT NULL,
        payload          jsonb NOT NULL,
        payment_ref      text,
        trace_context    text,
        status           text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DELIVERED', 'DEAD')),
        attempts         integer NOT NULL DEFAULT 0,
        next_attempt_at  timestamptz NOT NULL DEFAULT now(),
        delivered_at     timestamptz,
        last_error       text,
        created_at       timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT outbox_participant_seq UNIQUE (participant_id, seq)
      );
      CREATE INDEX outbox_due ON outbox_events (status, next_attempt_at);

      CREATE TABLE settlement_files (
        id            uuid PRIMARY KEY,
        cycle_id      uuid NOT NULL REFERENCES cycles(id),
        format        text NOT NULL CHECK (format IN ('JSON', 'CSV', 'USDC_INSTRUCTION')),
        content       text NOT NULL,
        sha256        text NOT NULL,
        generated_at  timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT settlement_files_cycle_format UNIQUE (cycle_id, format)
      );

      CREATE TABLE audit_log (
        id          bigserial PRIMARY KEY,
        at          timestamptz NOT NULL DEFAULT now(),
        actor_type  text NOT NULL CHECK (actor_type IN ('participant', 'operator', 'system')),
        actor_id    text NOT NULL,
        action      text NOT NULL,
        resource    text,
        outcome     text NOT NULL CHECK (outcome IN ('ALLOWED', 'DENIED')),
        reason      text,
        trace_id    text
      );
      CREATE INDEX audit_log_at ON audit_log (at);
    `);

    // Le rôle de l'application peut seulement ajouter et lire le journal
    // d'audit, jamais le modifier ni le supprimer.
    await q.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'switch_app') THEN
          CREATE ROLE switch_app LOGIN PASSWORD 'switch_app';
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO switch_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON participants, participant_event_seq, cycles, cycle_balances,
        payments, payment_status_history, outbox_events, settlement_files TO switch_app;
      GRANT SELECT, INSERT ON audit_log TO switch_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO switch_app;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TABLE audit_log, settlement_files, outbox_events, payment_status_history, payments,
        cycle_balances, cycles, participant_event_seq, participants;
      DROP SEQUENCE payment_ref_seq;
    `);
  }
}
