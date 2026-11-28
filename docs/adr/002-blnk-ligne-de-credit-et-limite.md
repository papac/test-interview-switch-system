# ADR-002 — Blnk tient les positions : ligne de crédit par cycle, décision synchrone

- Statut : accepté
- Date : 2026-11-27

## Contexte

Les positions des participants, leurs limites d'exposition et les écritures de compensation doivent être tenues
dans Blnk ; le switch ne tient aucun solde en parallèle. La limite ne doit **jamais** être dépassée, même avec 200
requêtes simultanées. Les paiements sont acceptés ou refusés en temps réel.

## Options

| | A. Blnk décide (retenue) | B. Le switch sérialise et décide |
|---|---|---|
| Décision | Blnk refuse sous son verrou de solde | lecture du solde Blnk puis écriture, sous verrou du switch |
| Source de vérité | Blnk | switch + Blnk |
| Appels | 1 | 2 |

Le mode file d'attente de Blnk (réponse `QUEUED`, refus asynchrone) est écarté : il est incompatible avec le temps réel.

## Décision

**Chaque participant a, pour chaque cycle, un solde Blnk crédité de sa limite.** À l'ouverture du cycle, une écriture
`limit:{cycle}:{participant}` part de `@limits`. Ensuite :
- les paiements sont postés `skip_queue: true`, `allow_overdraft: false`. Blnk refuse (`400 TXN_INSUFFICIENT_FUNDS`)
  dès que le solde passerait sous zéro, c'est-à-dire dès que la position nette passerait sous `−limite` ;
- **la limite porte sur la position nette** : recevoir redonne de la marge, comme un plafond de position débitrice
  nette en chambre de compensation. Les paiements sont donc appliqués immédiatement (pas d'*inflight*) ;
- un changement de limite en cours de cycle est une écriture `limit-adj:{cycle}:{participant}:{n}` ;
- à la clôture, `limit-release` reprend l'octroi. Le solde restant **est** la position nette, comparée au fichier de
  règlement ; `settle:{cycle}:{participant}` le ramène ensuite à zéro contre `@settlement-{cycle}` ;
- **l'annulation** est une écriture inverse `cancel:{id}`, avec `allow_overdraft: true`. Le droit d'annuler prime,
  même si l'annulation pousse le récepteur au-delà de sa limite. C'est tracé (`limit.breached_by_cancellation`).

Toutes les références sont déterministes. Rejouer une étape renvoie `409 TXN_DUPLICATE_REFERENCE` et ne produit
jamais de double écriture. C'est ce qui rend sûres la récupération des paiements interrompus (re-post de `pay:{id}`)
et la reprise d'une clôture. Les références utilisent l'identifiant du cycle (UUID), pas son numéro, qui repartirait
de 1 après une remise à zéro de la base.

**Preuves** :
- le spike (`tests/spike`) : 200 débits concurrents sur un solde de 10 000 → exactement 10 appliqués ;
- l'e2e n°1 : 200 paiements simultanés à 10 000 XOF de la limite → exactement 10 acceptés, solde Blnk = 0 ;
- l'e2e n°5 : soldes Blnk = fichier de règlement, puis retour à zéro.

## Fonctions de Blnk utilisées

Ledgers et soldes · transactions synchrones `skip_queue` · refus sur fonds insuffisants · références uniques ·
`meta_data` · indicateurs internes (`@limits`, `@settlement-…`) · soldes historiques `GET /balances/{id}/at`
(concordance à l'instant de clôture).

## Fonctions non utilisées, et pourquoi

*inflight* : incompatible avec une limite en position nette. Webhooks globaux de Blnk : pas de relance en cas d'échec,
c'est l'outbox du switch qui notifie. *Balance monitors* : remplacés par le refus synchrone. Transactions groupées
(`/transactions/bulk`) : asynchrones par défaut, et des écritures unitaires idempotentes suffisent à 3–40
participants. Réconciliation Blnk : hors périmètre (voir « 2 semaines de plus »).

## Ce qui reste dans la base du switch

Les participants, les cycles et la correspondance `cycle_balances` (vers l'identifiant du solde Blnk). Les paiements
et leur historique, l'outbox, les fichiers de règlement et le journal d'audit. **Aucun solde.**

## Secrets d'infrastructure

Le switch ne stocke aucun secret de participant ou d'opérateur : les secrets clients des participants sont dans
Keycloak, donnés une seule fois à l'inscription, et le switch ne fait que relayer la demande de jeton puis vérifier les
jetons. Il détient deux secrets d'infrastructure :
- sa clé privée ES256, pour s'authentifier auprès de Keycloak (introspection, `private_key_jwt`) et signer les
  webhooks ;
- la clé d'API Blnk.

En production, les deux iraient dans un KMS/HSM, avec rotation.

## Conséquences

- La règle la plus critique (ne jamais dépasser la limite) est assurée par le contrôle le plus central du ledger,
  pas par du code du switch.
- Le débit est borné par Blnk sur un solde chaud. Mesure et remède : `docs/performance.md`, `docs/architecture.md`.
