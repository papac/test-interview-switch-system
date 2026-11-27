# Séquence d'un paiement, avec cas d'échec

![Séquence d'un paiement, avec cas d'échec](sequence-payment.svg)

Le diagramme ci-dessus (`sequence-payment.svg`) est l'image de référence. Le bloc Mermaid ci-dessous décrit la même
séquence en texte, pour la relecture et les diffs.

```mermaid
sequenceDiagram
    autonumber
    participant P as Participant (alpha-pay)
    participant KC as Keycloak
    participant API as switch-api
    participant DB as Postgres (switch)
    participant BL as Blnk
    participant N as switch-notifier
    participant R as Participants (webhooks)

    P->>KC: client credentials + private_key_jwt
    KC-->>P: jeton d'accès (5 min)
    P->>API: POST /v1/payments<br/>Bearer, X-Signature, X-Timestamp, Idempotency-Key
    API->>API: JWT (JWKS) · rôle payments:send
    API->>KC: introspection (cache 5 s)
    alt jeton révoqué / client désactivé
        API-->>P: 401 UNAUTHENTICATED
    else Keycloak injoignable
        API-->>P: 503 AUTH_UNAVAILABLE (refus fermé)
    end
    API->>API: signature ES256 + fenêtre ±60 s
    alt corps modifié / mauvaise clé / horodatage expiré
        API-->>P: 401 INVALID_SIGNATURE / REQUEST_EXPIRED
    end
    API->>DB: clé d'idempotence déjà connue ?
    alt même clé, même corps (rejeu)
        API-->>P: réponse d'origine, aucun effet nouveau
    else même clé, corps différent
        API-->>P: 409 IDEMPOTENCY_CONFLICT
    end
    API->>API: feature flags (type MERCHANT, onboarding)
    alt fonctionnalité désactivée pour ce participant
        API-->>P: 403 FEATURE_DISABLED
    end

    Note over API,DB: Tx1
    API->>DB: SELECT cycle OPEN FOR SHARE<br/>INSERT payment RECEIVED (cycle_id)
    Note over API,BL: Tx2 — verrou partagé du cycle tenu jusqu'au commit
    API->>DB: SELECT cycle FOR SHARE · payment FOR UPDATE
    API->>DB: pg_advisory_lock(participants) — file avant Blnk
    API->>BL: POST /transactions pay:{id}<br/>skip_queue, allow_overdraft=false
    API->>DB: pg_advisory_unlock
    alt appliquée (ou 409 doublon = déjà appliquée)
        API->>DB: payment ACCEPTED + outbox payment.accepted ×2 · COMMIT
        API-->>P: 201 ACCEPTED
    else 400 TXN_INSUFFICIENT_FUNDS
        API->>DB: payment REJECTED + outbox payment.rejected · COMMIT
        API-->>P: 422 EXPOSURE_LIMIT_EXCEEDED
    else Blnk injoignable / timeout
        API->>DB: ROLLBACK (paiement reste RECEIVED)
        API-->>P: 202 RECEIVED
        Note over API,BL: switch-cycles re-poste pay:{id} toutes les 5 s :<br/>doublon → ACCEPTED, insuffisant → REJECTED
    end

    Note over API,DB: crash entre Blnk et le COMMIT → RECEIVED en base,<br/>écriture présente dans Blnk → la récupération obtient<br/>« doublon » → ACCEPTED, sans double écriture

    loop toutes les 200 ms
        N->>DB: SELECT outbox PENDING FOR UPDATE SKIP LOCKED
        N->>R: POST webhook signé (X-Switch-Signature, X-Event-Id, X-Event-Seq, traceparent)
        alt 2xx
            N->>DB: DELIVERED · COMMIT
        else échec / timeout
            N->>DB: attempts+1, backoff (1 s → 1 h), DEAD après 24 h
        end
    end
    Note over N,DB: notifier tué en plein envoi → transaction annulée,<br/>événements relivrés (au moins une fois, dédupliqués par X-Event-Id)
```
