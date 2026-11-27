# Schéma de données

Deux bases distinctes, dans le même conteneur Postgres de dev :

- **Blnk** (base `blnk`) tient **tous les soldes** : positions par cycle, limites octroyées, écritures de compensation.
- **Le switch** (base `switch`) ne tient que des faits métier et des références vers Blnk. Aucune colonne de solde.
  Seule exception : `cycle_balances.granted_limit`, le paramètre de limite du cycle, miroir de l'écriture d'octroi Blnk.

Migration : `src/database/migrations/1764230400000-initial.ts`.

## Base du switch

![Schéma de données](data-model.svg)

Source Mermaid (même contenu, en texte) :

```mermaid
erDiagram
    participants ||--o{ payments : "émet (sender_id)"
    participants ||--o{ payments : "reçoit (receiver_id)"
    participants ||--o{ cycle_balances : "position par cycle"
    participants ||--|| participant_event_seq : "séquence d'événements"
    participants ||--o{ outbox_events : "destinataire"
    cycles ||--o{ cycle_balances : ""
    cycles ||--o{ payments : "rattachement à la réception"
    cycles ||--o{ settlement_files : ""
    payments ||--o{ payment_status_history : ""

    participants {
        uuid id PK
        text code UK "alpha-pay…"
        text type "FINTECH | MMO | BANK"
        text keycloak_client_id UK
        text status "ACTIVE | SUSPENDED"
        text webhook_url
        text jwks_url "clé publique (signatures)"
        bigint exposure_limit "limite des prochains cycles"
        boolean onboarding_gated "soumis au flag participant.onboarding"
    }
    cycles {
        uuid id PK
        int seq UK
        text status "PENDING | OPEN | CLOSING | CLOSED | SETTLED"
        text closing_step "reprise après crash"
        timestamptz opened_at
        timestamptz closed_at
        timestamptz settled_at
    }
    cycle_balances {
        uuid cycle_id PK, FK
        uuid participant_id PK, FK
        text blnk_balance_id UK "solde de cycle dans Blnk"
        bigint granted_limit "paramètre, pas un solde"
        int limit_adjustments
    }
    payments {
        uuid id PK "UUIDv7"
        text reference UK "PAY-YYYYMMDD-000123"
        uuid sender_id FK
        uuid receiver_id FK "null si récepteur inconnu"
        text receiver_code
        bigint amount "XOF"
        text type "TRANSFER | MERCHANT"
        text status
        uuid cycle_id FK
        text idempotency_key "UK avec sender_id"
        text request_hash "sha256 du corps"
        text ledger_txn_id
        text cancel_ledger_txn_id
        text rejection_reason
        jsonb payer "jamais loggé, masqué en lecture"
        jsonb payee
    }
    payment_status_history {
        bigserial id PK
        uuid payment_id FK
        text from_status
        text to_status
        timestamptz at
        text trace_id
    }
    outbox_events {
        uuid id PK
        uuid participant_id FK
        bigint seq "UK avec participant_id"
        text type
        jsonb payload "sans donnée personnelle"
        text payment_ref
        text trace_context "traceparent W3C"
        text status "PENDING | DELIVERED | DEAD"
        int attempts
        timestamptz next_attempt_at
    }
    participant_event_seq {
        uuid participant_id PK, FK
        bigint last_seq
    }
    settlement_files {
        uuid id PK
        uuid cycle_id FK
        text format "JSON | CSV | USDC_INSTRUCTION"
        text content
        text sha256
    }
    audit_log {
        bigserial id PK
        timestamptz at
        text actor_type
        text actor_id
        text action
        text resource
        text outcome "ALLOWED | DENIED"
        text reason
        text trace_id
    }
```

## Contraintes qui portent des règles métier

| Contrainte | Règle |
|---|---|
| `UNIQUE (sender_id, idempotency_key)` | une requête rejouée ne crée jamais un second paiement |
| index uniques partiels `cycles … WHERE status = 'OPEN' / 'CLOSING' / 'PENDING'` | au plus un cycle ouvert, une clôture à la fois |
| `UNIQUE (participant_id, seq)` sur `outbox_events` | séquence d'événements sans doublon par participant |
| `UNIQUE (cycle_id, format)` sur `settlement_files` | un fichier émis n'est jamais remplacé |
| rôle `switch_app` : `SELECT, INSERT` seulement sur `audit_log` | journal d'audit en ajout seul |

## Dans Blnk

| Objet | Rôle |
|---|---|
| ledger `switch-positions` (XOF, précision 1) | regroupe les soldes de cycle |
| un solde par (cycle, participant), `meta_data {participant, cycle}` | position du participant ; solde = limite octroyée + position nette |
| indicateur `@limits` | contrepartie des octrois, ajustements et reprises de limite |
| indicateur `@settlement-{cycleId}` | contrepartie des écritures de règlement ; revient à 0 |

Références d'écriture (uniques dans Blnk, donc rejouables sans double écriture) :
`limit:{cycle}:{participant}`, `limit-adj:{cycle}:{participant}:{n}`, `pay:{paymentId}`, `cancel:{paymentId}`,
`limit-release:{cycle}:{participant}`, `settle:{cycle}:{participant}`.
