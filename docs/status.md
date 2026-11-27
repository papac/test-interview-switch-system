# Diagrammes des statuts

## Paiement

![Statuts d'un paiement](status-payment.svg)

Source Mermaid (même contenu, en texte) :

```mermaid
stateDiagram-v2
    [*] --> RECEIVED : Tx1 — enregistré, rattaché au cycle ouvert
    RECEIVED --> ACCEPTED : Blnk applique pay:{id}\n(ou doublon = déjà appliqué)
    RECEIVED --> REJECTED : fonds insuffisants (EXPOSURE_LIMIT_EXCEEDED)\nrécepteur indisponible
    RECEIVED --> RECEIVED : Blnk indisponible / processus tué\n→ 202, récupération toutes les 5 s
    RECEIVED --> FAILED : réservé (aucun chemin actif)
    ACCEPTED --> CANCELLED : annulation par l'émetteur\n(cycle encore OPEN, écriture cancel:{id})
    ACCEPTED --> CLEARED : clôture du cycle (fichier de règlement émis)
    CLEARED --> SETTLED : règlement confirmé (écritures settle)
    REJECTED --> [*]
    CANCELLED --> [*]
    SETTLED --> [*]
```

Chaque transition est historisée dans `payment_status_history` (avec `trace_id`). Elle produit un événement outbox
dans la même transaction : `payment.accepted`, `payment.rejected` ou `payment.cancelled` pour l'émetteur et le récepteur.

## Cycle

![Statuts d'un cycle](status-cycle.svg)

Source Mermaid (même contenu, en texte) :

```mermaid
stateDiagram-v2
    [*] --> PENDING : provisionnement\n(soldes Blnk + octrois de limite)
    PENDING --> OPEN : premier démarrage, ou bascule\n(dans la même transaction que la fermeture du précédent)
    OPEN --> CLOSING : bascule — verrou exclusif sur le cycle
    state CLOSING {
        [*] --> SWITCHED
        SWITCHED --> ORPHANS_RESOLVED : paiements RECEIVED résolus
        ORPHANS_RESOLVED --> LIMITS_RELEASED : écritures limit-release
        LIMITS_RELEASED --> RECONCILED : soldes Blnk = paiements, somme = 0
        RECONCILED --> FILE_EMITTED : fichier JSON/CSV (+ USDC simulé)
    }
    CLOSING --> CLOSED : FILE_EMITTED
    CLOSED --> SETTLED : confirmation de règlement\n(soldes de cycle ramenés à 0)
    SETTLED --> [*]
```

`closing_step` est enregistré après chaque étape. Une clôture interrompue (crash, écart de rapprochement) reprend à
l'étape suivante : au démarrage de `switch-cycles`, ou à la clôture planifiée suivante. Les écritures Blnk ont des
références fixes, donc une reprise ne crée jamais de double écriture. Si le rapprochement ne tombe pas juste, le
cycle reste `CLOSING` et aucun fichier n'est émis.
