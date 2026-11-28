# Switch de règlement multi-participants — Design

Date : 2026-11-27
Statut : proposé, à valider

## 1. Intention

Rendu d'un test technique Backend Senior : un switch de paiement par lequel des participants
(fintechs, opérateurs Mobile Money, banques) s'envoient des paiements. Chaque paiement est accepté
ou refusé en temps réel ; l'argent est réellement échangé deux fois par jour, en net, à la clôture
d'un cycle (modèle chambre de compensation type GIM-UEMOA : autorisation temps réel, compensation
multilatérale, règlement différé).

Le jury évaluera le code, les documents, et neuf vérifications en direct (§13). Le rendu doit être
défendable ligne par ligne : on préfère moins de pièces, bien maîtrisées, à une pile exhaustive.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Les neuf vérifications du jury passent, chacune prouvée par un test automatisé reproductible.
- `docker compose up` lance tout, sans étape manuelle.
- Clean Architecture par fonctionnalité, frontières vérifiées automatiquement.
- Tous les livrables documentaires exigés (README, OpenAPI, schéma de données, diagramme des
  statuts, diagramme d'architecture, séquence avec cas d'échec, 2 ADR, document d'architecture
  2 pages, mesures de performance reproductibles, collection Bruno).

**Non-objectifs**
- Pas d'interface back-office (Filament écarté) : les opérateurs passent par l'API, démontrée via
  Bruno.
- Pas de change (FX) : une seule devise de compensation, XOF. Le change éventuel d'une remittance
  est l'affaire des participants, pas du switch.
- Pas de vrai rail de règlement : la confirmation de règlement est simulée par un opérateur.
- Pas de haute disponibilité multi-nœuds (décrite dans le document d'architecture, non construite).

**Anti-objectifs** (échec même si « ça marche »)
- Le switch tient un solde ou un compteur d'exposition à côté de Blnk.
- Un paiement peut être compté dans deux cycles, ou dans aucun.
- Une limite est dépassée, même d'une unité, sous concurrence.
- Un événement est perdu après un arrêt brutal.
- Une donnée sensible (jeton, signature, nom, téléphone, compte) apparaît dans les logs.

## 3. Contraintes

- Imposé : NestJS (choisi), PostgreSQL, Blnk, Keycloak (choisi), Docker Compose.
- ORM : TypeORM.
- Redis présent uniquement parce que Blnk l'exige ; le switch ne l'utilise pas.
- Pas de file de messages (justification §8.5).
- Partenaires simulés, noms fictifs (`alpha-pay`, `beta-mobile`, `gamma-bank`), aucune clé réelle :
  les clés de dev sont générées au premier démarrage.
- Volume cible : 3 participants, 20 paiements/s.

## 4. Approches considérées

Le point dur est la limite d'exposition sous concurrence, sans tenir de solde dans le switch.

| | A. Blnk décide seul (**retenue**) | B. Le switch sérialise, Blnk tranche |
|---|---|---|
| Principe | Transaction Blnk synchrone (`skip_queue: true`) ; Blnk refuse si fonds insuffisants, sous son verrou de solde (Redis + verrouillage optimiste) | Verrou Postgres par participant ; sous verrou, lecture de la position Blnk puis écriture |
| Appels Blnk / paiement | 1 | 2, sous verrou |
| Source de vérité de la décision | Blnk | Switch + Blnk |
| Risque | Dépend du comportement de verrouillage de Blnk (à prouver par le test des 200 requêtes) | Débit par participant plafonné plus tôt ; logique de contrôle dupliquée |

Écarté : mode file d'attente de Blnk (réponse `QUEUED`, refus asynchrone) — incompatible avec
l'acceptation temps réel.

**Choix : A** (retenu par le porteur du projet). B reste le plan de repli si le test de
concurrence échoue ; il ne change que l'adaptateur ledger.

**Mesure de la limite : position nette** (décision de l'auteur, à confirmer). Recevoir un paiement
redonne de la marge, comme un plafond de position débitrice nette en chambre de compensation.
Conséquences assumées :
- Les paiements sont appliqués immédiatement dans Blnk (pas de transaction *inflight*), sinon les
  crédits reçus ne compteraient pas dans le disponible.
- Une annulation est une écriture inverse, qui peut pousser le récepteur au-delà de sa propre
  limite. Le droit d'annulation prime (exigence métier) ; le cas est documenté dans l'ADR-002 et
  signalé dans les logs (`limit.breached_by_cancellation`).

**Raffinement de A — limite tenue par une ligne de crédit Blnk** (décision de l'auteur). Plutôt
que `overdraft_limit` (paramètre par transaction, interaction avec le contrôle de disponible non
documentée), la limite est matérialisée dans Blnk par une écriture :
- à l'ouverture d'un cycle, chaque participant reçoit une **écriture d'octroi de limite** depuis un
  solde interne `@limits` vers son solde de cycle ;
- les paiements sont postés avec `allow_overdraft: false` : Blnk refuse dès que le solde de cycle
  passerait sous zéro, c'est-à-dire dès que la position nette passerait sous `-limite` ;
- solde de cycle = limite octroyée + position nette ;
- à la clôture, l'octroi est repris (écriture inverse) : le solde de cycle restant **est** la
  position nette.

Avantages : on s'appuie sur le contrôle le plus central de Blnk (refus si fonds insuffisants),
la limite de chaque cycle est une écriture comptable auditable, et un changement de limite en cours
de cycle est une écriture d'ajustement, pas une mise à jour silencieuse.

## 5. Architecture

### Processus (une base de code NestJS, trois points d'entrée)

| Processus | Rôle |
|---|---|
| `switch-api` | API participants et back-office ; acceptation, annulation, consultation |
| `switch-notifier` | Livraison des événements de l'outbox par webhook signé, relances |
| `switch-cycles` | Planification et exécution des clôtures (cron + déclenchement manuel), récupération des paiements orphelins |

Chaque processus démarre le même module NestJS avec un sous-ensemble de fonctionnalités. Ce sont
les « services » à travers lesquels un paiement se suit dans les logs.

### Conteneurs Docker Compose

`postgres` (bases `switch`, `keycloak`, `blnk`, `unleash`), `redis` (pour Blnk), `blnk-server`,
`blnk-worker`, `keycloak` (import de realm au démarrage), `unleash`, `switch-api`,
`switch-notifier`, `switch-cycles`, `participant-sim`, `loki`, `alloy` (collecte des logs Docker),
`grafana`, `keygen` (init : génère les clés de dev). Profil `bench` : `k6`.

`participant-sim` joue les trois participants fictifs : il publie le JWKS de chacun (clés
publiques), signe les requêtes sortantes, reçoit et vérifie les webhooks, déduplique et compte les
événements reçus (utilisé par les tests de perte d'événements).

### Organisation du code (Clean Architecture par fonctionnalité)

```
src/
  shared/
    kernel/           Money (bigint, unités mineures), Result, Clock, Id (UUIDv7), erreurs de domaine
    infrastructure/   config, logger, database, feature-flags, tracing
  features/
    participants/     registre, limites configurées, statut
    payments/         initier, annuler, consulter
    cycles/           ouvrir, clôturer, compenser, fichier de règlement, régler
    notifications/    outbox, livraison, flux d'événements
    audit/            journal d'audit (accès refusés, actions opérateur)
    auth/             vérification des jetons, signatures, anti-rejeu (adaptateurs uniquement)
  apps/
    api.main.ts  notifier.main.ts  cycles.main.ts
```

Dans chaque fonctionnalité :
- `domain/` : entités, objets valeur, règles, machine à états. TypeScript pur, aucun import NestJS,
  TypeORM, HTTP ou client Blnk.
- `application/` : cas d'usage et **ports** (interfaces) : `LedgerPort`, `PaymentRepository`,
  `CycleGate`, `OutboxPort`, `FeatureFlags`, `Clock`. Dépend du domaine uniquement.
- `infrastructure/` : adaptateurs (contrôleurs HTTP, repositories TypeORM, client Blnk, client
  Unleash), et le module NestJS qui câble les ports.
- `index.ts` : seule surface publique de la fonctionnalité (cas d'usage et types de contrat).

**Frontières vérifiées** par `dependency-cruiser`, exécuté dans `npm test` :
- `domain/` n'importe que `domain/` et `shared/kernel`.
- `application/` n'importe pas `infrastructure/`, ni `@nestjs/*`, `typeorm`, `axios`.
- Une fonctionnalité n'importe une autre que via son `index.ts`.
- Une règle volontairement cassée dans un test de démonstration montre l'échec (pour la
  restitution).

Les entorses assumées pour la performance sont listées dans l'ADR-001 (notamment : le verrou de
cycle est un détail Postgres exposé derrière le port `CycleGate`, et les lectures de position
interrogent Blnk directement sans passer par le domaine).

## 6. Modèle ledger dans Blnk (ce que Blnk tient)

- Un ledger `switch-positions`, devise XOF (précision 1, pas d'unité mineure).
- Soldes internes : `@limits` (contrepartie des octrois de limite), `@settlement:{cycleSeq}`
  (contrepartie des écritures de règlement).
- Par cycle et par participant : un solde de cycle, créé à la pré-ouverture du cycle, avec
  `meta_data` = `{participant, cycle}`.
- Écritures, toutes avec une `reference` déterministe (déduplication par Blnk) :

| Écriture | Référence | Source → destination | Options |
|---|---|---|---|
| Octroi de limite | `limit:{cycle}:{participant}` | `@limits` → solde de cycle | `allow_overdraft` sur `@limits` |
| Ajustement de limite | `limit-adj:{cycle}:{participant}:{n}` | dans un sens ou l'autre | idem |
| Paiement | `pay:{paymentId}` | cycle émetteur → cycle récepteur | `skip_queue: true`, `allow_overdraft: false` |
| Annulation | `cancel:{paymentId}` | cycle récepteur → cycle émetteur | `skip_queue: true`, `allow_overdraft: true` |
| Reprise de limite | `limit-release:{cycle}:{participant}` | solde de cycle → `@limits` | `allow_overdraft: true` |
| Règlement | `settle:{cycle}:{participant}` | solde de cycle ↔ `@settlement:{cycle}` | ramène le solde de cycle à 0 |

Fonctions Blnk utilisées et pourquoi : ledgers et soldes (positions par cycle), transactions
synchrones `skip_queue` (décision temps réel sous verrou), refus sur fonds insuffisants (limite),
références uniques (idempotence côté ledger), `meta_data` (lien paiement/cycle, utilisé par la
récupération), soldes historiques `GET /balances/{id}/at` (preuve de concordance), transactions
groupées `POST /transactions/bulk` pour les écritures de clôture et de règlement (atomiques).

Non utilisés, avec raison : *inflight* (incompatible avec la position nette), webhooks globaux
(pas de relance : l'outbox du switch est la source des notifications), balance monitors
(remplacés par le refus synchrone), réconciliation Blnk (hors périmètre, mentionnée dans le
« 2 semaines de plus »).

## 7. Ce qui reste dans la base du switch (PostgreSQL, TypeORM)

Aucun montant de solde ; seulement des faits métier et des références vers Blnk.

- `participants` : id, code unique, nom, type (`FINTECH|MMO|BANK`), `keycloak_client_id` unique,
  statut, `webhook_url`, `jwks_url`, limite configurée (paramètre de politique, appliquée par
  écriture Blnk à chaque cycle), `blnk_identity_id`.
- `cycles` : id, `seq`, statut (`PENDING|OPEN|CLOSING|CLOSED|SETTLED`), horodatages,
  `closing_step` (reprise après crash). Index unique partiel : au plus un `OPEN`.
- `cycle_balances` : (cycle, participant) → `blnk_balance_id`, id de l'écriture d'octroi.
- `payments` : id UUIDv7, `reference` lisible (`PAY-20261127-000123`), émetteur, récepteur,
  montant (bigint), devise, type, statut, `cycle_id`, `idempotency_key`, `request_hash`,
  `blnk_txn_id`, `cancel_blnk_txn_id`, motif de refus, horodatages.
  Unique `(sender_id, idempotency_key)`.
- `payment_status_history` : transitions, acteur, horodatage, `trace_id`.
- `outbox_events` : id, `participant_id` destinataire, `seq` par participant (monotone), type,
  payload, `trace_context`, `created_at`, `attempts`, `next_attempt_at`, `delivered_at`,
  `last_error`, statut (`PENDING|DELIVERED|DEAD`).
- `settlement_files` : cycle, format (JSON, CSV), contenu, SHA-256, horodatage.
- `audit_log` (append-only, `UPDATE/DELETE` révoqués pour le rôle applicatif) : horodatage, type
  d'acteur, id d'acteur, action, ressource, résultat (`ALLOWED|DENIED`), motif, `trace_id`.

Le schéma est livré en Mermaid (ER) dans `docs/data-model.md`.

## 8. Mécanismes

### 8.1 Accepter un paiement

1. **Authentification** (guard) : jeton JWT vérifié via le JWKS Keycloak (en cache), puis
   introspection Keycloak avec cache de 5 s par jeton (révocation sans redémarrage, §9).
2. **Autorisation** : rôle client `payments:send` ; l'émetteur est déduit du jeton, jamais du corps.
3. **Intégrité et anti-rejeu** :
   - en-tête `X-Signature` : JWS détaché (ES256) sur `méthode + chemin + SHA-256(corps) +
     X-Timestamp + Idempotency-Key`, signé avec la clé privée du participant ; le switch vérifie
     avec la clé publique publiée au `jwks_url` du participant (en cache). Aucune clé secrète
     côté switch ;
   - `X-Timestamp` accepté dans une fenêtre de ±60 s ;
   - `Idempotency-Key` obligatoire. Même clé + même hash de requête → la réponse d'origine est
     renvoyée, sans nouvel effet. Même clé + corps différent → `409`.
4. **Feature flag** du type de paiement et du participant (§10). Désactivé → `403
   FEATURE_DISABLED`.
5. **Tx1** : insertion du paiement en `RECEIVED` (la contrainte d'unicité tranche les doublons
   concurrents de la même clé d'idempotence), commit.
6. **Tx2** via `CycleGate.withOpenCycle` : `SELECT … FROM cycles WHERE status='OPEN' FOR SHARE`,
   puis appel Blnk (paiement, `reference = pay:{id}`, `meta_data` avec le cycle), puis :
   - succès → `ACCEPTED`, `cycle_id`, `blnk_txn_id`, événements outbox `payment.accepted`
     (émetteur et récepteur) ; commit ;
   - `TXN_INSUFFICIENT_FUNDS` → `REJECTED` (`EXPOSURE_LIMIT_EXCEEDED`), événement outbox
     émetteur ; commit ;
   - erreur ou délai dépassé côté Blnk → rollback, le paiement reste `RECEIVED`, réponse `202`
     avec statut `RECEIVED` ; la récupération (8.4) tranche.
7. Réponses : `201` accepté, `422` refusé (corps = paiement avec motif), `202` en attente.

Le verrou partagé sur la ligne de cycle ne bloque pas les paiements entre eux ; il empêche la
clôture de basculer pendant qu'un paiement est en cours d'écriture.

### 8.2 Annuler un paiement

Rôle `payments:cancel`, émetteur uniquement. Via `CycleGate.withOpenCycle` : le paiement doit être
`ACCEPTED` et rattaché au cycle `OPEN`, sinon `409 CYCLE_CLOSED`. Écriture Blnk
`cancel:{id}`, statut `CANCELLED`, événements outbox aux deux parties. Rejouer l'annulation renvoie
le même résultat (idempotent par état).

### 8.3 Clôturer un cycle (paiements continus pendant la clôture)

Machine à états reprenable ; chaque étape est idempotente (références Blnk déterministes) et
`closing_step` est persisté après chaque étape.

0. **Pré-ouverture** (avant l'heure de clôture) : le cycle N+1 est créé en `PENDING`, ses soldes
   et ses octrois de limite sont écrits dans Blnk.
1. **Bascule** (une transaction) : `SELECT … FOR UPDATE` sur le cycle N (attend la fin des
   paiements en cours, qui tiennent un `FOR SHARE`), N → `CLOSING`, N+1 → `OPEN`, commit. Les
   nouveaux paiements attendent quelques millisecondes puis voient N+1. Aucun paiement ne peut
   être écrit dans N après la bascule.
2. **Orphelins** : résolution des paiements `RECEIVED` créés avant la bascule (8.4).
3. **Reprise des limites** : écritures `limit-release` du cycle N.
4. **Calcul et contrôles** : lecture des soldes de cycle N dans Blnk = positions nettes.
   Contrôles bloquants : somme des positions = 0 ; chaque position = agrégat des paiements
   `ACCEPTED` (moins `CANCELLED`) du cycle en base. Écart → le cycle reste `CLOSING`, alerte
   (log `cycle.reconciliation_failed`), aucun fichier émis.
5. **Fichier de règlement** (JSON + CSV, SHA-256), cycle → `CLOSED`, paiements du cycle →
   `CLEARED`, événements outbox `cycle.closed` et `settlement.position` à chaque participant.
6. **Règlement** (déclenché par un opérateur `ops-settlement`, simulant la confirmation de l'agent
   de règlement) : écritures `settle` groupées et atomiques ramenant chaque solde de cycle à 0
   contre `@settlement:{cycle}`, qui revient lui-même à 0 ; cycle → `SETTLED`, paiements →
   `SETTLED`.

Horaires par défaut : clôtures planifiées à 11:00 et 17:00 UTC (configurables), plus la clôture
manuelle (`ops-settlement`) utilisée pendant la démo.

### 8.4 Récupération des paiements orphelins

Un paiement `RECEIVED` depuis plus de 10 s (ou lors de l'étape 2 de clôture) est résolu en
cherchant dans Blnk la transaction de référence `pay:{id}` :
- trouvée → `ACCEPTED`, cycle lu dans `meta_data`, événements outbox ;
- absente → nouvelle tentative de Tx2 si le cycle d'origine est encore ouvert, sinon `FAILED`
  avec événement.

Le moyen exact de chercher une transaction par référence dans Blnk est à vérifier par le
constructeur (filtre sur la liste des transactions ou recherche) ; à défaut, la recherche se fait
par `meta_data`.

### 8.5 Événements sans perte (outbox)

- Toute transition d'état insère ses événements dans `outbox_events` **dans la même transaction**
  que la transition.
- `switch-notifier` : `SELECT … FOR UPDATE SKIP LOCKED LIMIT 100` sur les événements dus, POST
  vers le `webhook_url` du destinataire, signé (JWS ES256 avec la clé du switch, JWKS publié sur
  `/.well-known/jwks.json`). En-têtes : `X-Event-Id`, `X-Event-Seq`, `traceparent`.
- Relances avec backoff exponentiel plafonné (jusqu'à 24 h), puis `DEAD` et alerte ;
  rejeu manuel par `ops-admin`.
- Garantie : au moins une fois. Le récepteur déduplique sur `X-Event-Id` et ordonne sur
  `X-Event-Seq`.
- Rattrapage : `GET /v1/events?after={seq}` permet à un participant de récupérer tout événement
  manqué.
- Pourquoi pas une file de messages : à 20 paiements/s, l'outbox Postgres donne l'atomicité
  état + événement sans transaction distribuée ; une file ajouterait un composant à opérer sans
  supprimer l'outbox (il faudrait toujours publier de façon fiable). Le passage à une file est
  décrit pour 500 paiements/s.

## 9. Authentification et autorisation (Keycloak)

> **Révision du 28/11/2026 (simplification).** Les participants s'authentifient désormais par `clientId` +
> `clientSecret` (client Keycloak confidentiel, secret donné une seule fois à l'inscription), échangés contre un JWT
> de 5 minutes par `POST /v1/auth/token` (le switch relaie à Keycloak). La signature des requêtes (`X-Signature`,
> `X-Timestamp`, §8.1 étape 3) et `private_key_jwt` côté participants sont retirés : le rejeu reste bloqué par
> l'`Idempotency-Key`, l'intégrité en transit relève de TLS. L'introspection (révocation en 5 s) est inchangée. La
> collection Bruno est retirée : la collection Postman (`postman/`) est la seule collection d'API. Le texte ci-dessous
> décrit le design d'origine.

**Realm `switch`.**

**Participants** (machine à machine) : OAuth2 *client credentials*, authentification du client par
`private_key_jwt` (le participant signe une assertion avec sa clé privée ; Keycloak lit sa clé
publique via `jwks.url` pointant sur `participant-sim`). Ni le switch ni Keycloak ne détiennent de
secret partagé. Rôles client : `payments:send`, `payments:cancel`, `payments:read`. Le jeton porte
le `client_id`, mappé vers le participant.

**Opérateurs** : *authorization code + PKCE* (dans Bruno). Rôles realm : `ops-viewer` (consulter
paiements, cycles, fichiers), `ops-settlement` (clôturer, régler), `ops-risk` (modifier les
limites, suspendre un participant), `ops-auditor` (journal d'audit), `ops-admin` (rejeu d'outbox).

**Durées de vie** : jeton d'accès 5 min (participants et opérateurs) ; session opérateur 30 min,
rafraîchissement 30 min ; pas de rafraîchissement pour les participants.

**Révocation sans redémarrage** : désactiver le client (ou l'utilisateur) dans Keycloak.
L'introspection, mise en cache 5 s par jeton, renvoie `active: false` ; le jeton est refusé au plus
5 s après. Le comportement de Keycloak pour l'introspection d'un jeton d'un client désactivé est à
confirmer par le test ; repli : écouter les événements admin Keycloak.

**Autorisation fine** :
- un participant ne consulte que les paiements dont il est émetteur ou récepteur, n'annule que
  ceux dont il est émetteur ;
- un accès au paiement d'un autre participant → `403`, entrée `audit_log` `DENIED` ;
- un opérateur sans le rôle requis → `403`, entrée `audit_log` `DENIED` et log
  `authz.denied`. Toute action opérateur réussie est aussi auditée.

## 10. Feature flags (Unleash)

Unleash auto-hébergé dans Compose, environnements `development` et `production`. Le SDK Node
interroge Unleash toutes les 5 s et garde la dernière configuration connue si Unleash est
indisponible ; défaut sûr = désactivé pour les nouvelles fonctionnalités.

Flags, avec contrainte de contexte `participantId` (= code participant) :
- `payment-type.merchant` : nouveau type de paiement `MERCHANT`, à côté de `TRANSFER` ;
- `participant.onboarding` : un nouveau participant (`delta-wallet`, présent dans Keycloak et en
  base) ne peut envoyer que si le flag est actif pour lui ;
- `settlement.usdc` : à la clôture, produit en plus une instruction de règlement USDC simulée
  pour les participants activés (aucune chaîne réelle).

Démo : désactiver `payment-type.merchant` pour `alpha-pay` dans l'UI Unleash ; en moins de 5 s,
ses paiements `MERCHANT` sont refusés (`403 FEATURE_DISABLED`), sans redéploiement.

## 11. Logs et traçabilité

- `pino` en JSON sur stdout, un logger partagé (`shared/infrastructure/logger`).
- Champs : `ts`, `level`, `service`, `env`, `trace_id`, `span_id`, `payment_ref`,
  `participant`, `cycle`, `event`, `outcome`, `duration_ms`.
- Rédaction à la source : en-têtes `Authorization`, `X-Signature`, corps de jetons, noms,
  téléphones et numéros de compte (masqués). Un test unitaire vérifie la rédaction.
- Corrélation : contexte W3C `traceparent` propagé de `switch-api` vers l'outbox (stocké dans la
  ligne), `switch-notifier`, puis `participant-sim`. La `reference` du paiement est présente dans
  chaque ligne qui le concerne, dans tous les services.
- Acheminement : Docker → `alloy` → `loki` → `grafana` (source et tableau de bord provisionnés,
  dont un panneau « Retrouver un paiement » paramétré par référence, LogQL
  `{app="switch"} | json | payment_ref="PAY-…"`).
- Conservation : logs opérationnels 30 jours dans Loki (configuré) ; journal d'audit dans
  Postgres, append-only, conservation cible 10 ans (hypothèse alignée sur les obligations
  d'archivage comptable, à confirmer avec la conformité), archivé à froid au-delà d'un an
  (décrit, non construit).

## 12. API (v1, OpenAPI dans `docs/openapi.yaml`)

Participants :
- `POST /v1/payments` — `{receiver, amount, currency, type, externalRef, payer?, payee?}`
- `GET /v1/payments/{id}`, `GET /v1/payments?cycle=&status=`
- `POST /v1/payments/{id}/cancel`
- `GET /v1/positions/current` — position du participant dans le cycle ouvert (lue dans Blnk)
- `GET /v1/events?after={seq}`

Back-office (`/v1/admin`) :
- `POST /cycles/close` (`ops-settlement`), `POST /cycles/{id}/settle` (`ops-settlement`)
- `GET /cycles`, `GET /cycles/{id}`, `GET /cycles/{id}/settlement-file` (`ops-viewer`)
- `GET /payments?reference=` (`ops-viewer`)
- `PUT /participants/{code}/limit`, `POST /participants/{code}/suspend` (`ops-risk`)
- `GET /audit` (`ops-auditor`)
- `POST /outbox/{id}/replay` (`ops-admin`)

Santé : `/health/live`, `/health/ready`.

Erreurs au format `application/problem+json` avec un `code` stable (`EXPOSURE_LIMIT_EXCEEDED`,
`IDEMPOTENCY_CONFLICT`, `INVALID_SIGNATURE`, `REQUEST_EXPIRED`, `CYCLE_CLOSED`,
`FEATURE_DISABLED`, `FORBIDDEN`).

## 13. Preuves (tests) — une par vérification du jury

Tests de domaine (Jest, sans infrastructure) : machine à états des paiements et des cycles,
calcul de compensation, invariant somme = 0.

Tests de bout en bout contre la pile Compose (`npm run test:e2e`), un fichier par vérification :

| # | Vérification | Test |
|---|---|---|
| 1 | 200 requêtes simultanées près de la limite | limite = 1 000 000, position à −990 000, 200 paiements de 1 000 en parallèle : exactement 10 acceptés, position finale lue dans Blnk ≥ −limite |
| 2 | Rejeu d'une requête valide | même requête signée 2 fois, puis 50 fois en parallèle : un seul paiement, une seule écriture Blnk, réponses identiques |
| 3 | Arrêt brutal | charge en cours, `docker kill` de `switch-api` puis `switch-notifier`, redémarrage : tout événement en base est reçu par `participant-sim`, aucun paiement ne reste `RECEIVED` |
| 4 | Clôture sous charge | charge continue, clôture déclenchée : chaque paiement accepté appartient à exactement un cycle ; positions du cycle clos = agrégats en base |
| 5 | Blnk = fichier de règlement | pour chaque participant, position du fichier = solde de cycle Blnk (et solde historique à l'heure de clôture) |
| 6 | Participant désactivé dans Keycloak | désactivation via l'API admin Keycloak, paiement refusé en ≤ 6 s, switch non redémarré |
| 7 | Accès au paiement d'un autre | consulter et annuler → `403`, audit `DENIED` |
| 8 | Opérateur sans le bon rôle | `ops-viewer` tente une clôture → `403`, ligne `audit_log` présente |
| 9 | Performances reproductibles | `make bench` (k6) : 20 paiements/s pendant 5 min puis montée progressive ; p50/p95/p99, taux d'erreur, débit max ; résultats dans `docs/performance.md` avec la machine |

Plus : test d'architecture (`dependency-cruiser`), test de rédaction des logs, test de feature flag
(désactivation → refus sans redémarrage).

**Premier jalon de construction** : un test de spike sur Blnk seul (200 transactions
`skip_queue` concurrentes sur un même solde, `allow_overdraft: false`) pour valider le choix A
avant d'écrire le reste. Échec → approche B.

## 14. Documents livrés

- `README.md` : lancement, choix, limites, ce qui a été réellement testé, ce qui manque et
  comment le faire, ce que je ferais avec 2 semaines de plus.
- `docs/openapi.yaml`, `bruno/` (collection avec scripts de signature).
- `docs/data-model.md` (ER Mermaid), `docs/status.md` (statuts paiement et cycle, Mermaid),
  `docs/architecture.md` (diagramme d'une page + 2 pages : ce qui casse à 40 participants et
  500 paiements/s, ce qui change, règlement en USDC, risques techniques et réglementaires),
  `docs/sequence-payment.md` (séquence avec cas d'échec : limite, rejeu, Blnk indisponible,
  crash entre Blnk et commit), `docs/performance.md`.
- `docs/adr/001-clean-architecture-frontieres.md`, `docs/adr/002-blnk-ligne-de-credit.md`.

## 15. Statuts

Paiement : `RECEIVED → ACCEPTED | REJECTED | FAILED` ; `ACCEPTED → CANCELLED` (cycle ouvert) ;
`ACCEPTED → CLEARED` (cycle clos) `→ SETTLED` (cycle réglé).

Cycle : `PENDING → OPEN → CLOSING → CLOSED → SETTLED`.

## 16. Cas limites tranchés (décisions de l'auteur)

- Émetteur = récepteur → `422 INVALID_RECEIVER`. Récepteur suspendu ou inconnu →
  `422 RECEIVER_UNAVAILABLE` (enregistré `REJECTED`, sans écriture Blnk).
- Montant : entier strictement positif, plafond unitaire configurable (défaut 5 000 000 XOF).
- Participant suspendu (statut switch ou désactivé dans Keycloak) : ne peut plus envoyer ni
  annuler ; ses paiements déjà acceptés restent dans le cycle et il figure au fichier de règlement.
- Baisse de limite en cours de cycle sous l'exposition actuelle : l'écriture d'ajustement est
  passée (`allow_overdraft: true`), le solde de cycle devient négatif, donc tout nouveau paiement
  sortant est refusé jusqu'à ce que des paiements reçus ramènent la position dans la limite.
- Participant ajouté en cours de cycle : ses soldes de cycle et son octroi sont créés à
  l'activation ; il participe au cycle ouvert.
- Clôture lancée alors qu'une clôture précédente est encore `CLOSING` : refusée (`409`), une seule
  clôture à la fois.
- Dépôt Git : initialisé au début de la construction ; ce document y sera le premier commit.

## 17. Laissé au constructeur

- Structure fine des modules NestJS, nommage interne, choix des bibliothèques secondaires
  (`jose` pour JWS/JWT, client HTTP, `nestjs-pino`, `unleash-client`).
- Le moyen de retrouver une transaction Blnk par référence (8.4).
- Les scripts Bruno de signature et l'obtention de jeton `private_key_jwt`.
- Paramètres de backoff précis, taille des lots du notifier.
- Le contenu exact des 2 pages d'architecture, à partir des pistes du §14.
