# Visite guidée du code

Ce document explique comment lire le code sans s'y perdre. Il ne décrit pas tout : il dit où regarder, ce qu'on peut
survoler, et comment suivre un paiement, une clôture et un événement, fichier par fichier.

## Trois règles pour lire ce code

1. **Toutes les fonctionnalités ont la même forme.** `src/app/` contient six dossiers (`payments`, `cycles`,
   `participants`, `notifications`, `auth`, `audit`). Dans chacun, on retrouve toujours les mêmes sous-dossiers :

   | Sous-dossier | Ce qu'on y trouve | Faut-il le lire ? |
   |---|---|---|
   | `core/domain/` | les règles pures : entités, machines à états, calculs | oui, c'est court |
   | `core/application/services/` | **la vraie logique** : ce que fait chaque cas d'usage | **oui, en priorité** |
   | `core/application/ports/` | des interfaces : « j'ai besoin de quelque chose qui sait faire ça » | en survol |
   | `infrastructure/` | le code qui parle à Postgres, Blnk, Keycloak, HTTP | quand on veut le détail technique |
   | `interface/` | les routes HTTP, les workers, les commandes et requêtes | les contrôleurs, oui ; le reste en survol |

2. **La logique est toujours dans un service.** Si tu cherches ce que fait une route, ouvre le contrôleur pour voir
   quel service est appelé, puis va directement dans `core/application/services/`. Tout ce qu'il y a entre les deux
   n'est que de la transmission.

3. **Le switch ne calcule aucun solde.** Si tu cherches où la limite est vérifiée, tu ne la trouveras pas dans le
   switch : c'est Blnk qui refuse le paiement. Le switch se contente d'écrire dans Blnk et de lire sa réponse.

## Ce qu'on peut survoler

Une bonne partie des fichiers sert seulement à brancher les pièces entre elles. Ils sont nécessaires, mais il n'y a
rien à comprendre dedans.

| Fichiers | Ce qu'ils font | Pourquoi ils existent |
|---|---|---|
| `interface/commands/*.ts`, `interface/queries/*.ts` | une classe « commande » et un « handler » qui appelle le service, rien de plus | le style CQRS du gabarit : le contrôleur passe par un bus au lieu d'appeler le service directement |
| `*.provider.ts` | construisent chaque service en lui donnant ses dépendances | les services ne connaissent pas NestJS ; il faut donc les assembler à la main |
| `*.module.ts` | déclarent les pièces d'une fonctionnalité auprès de NestJS | obligatoire avec NestJS |
| `index.ts` | liste ce qu'une fonctionnalité montre aux autres | une fonctionnalité n'a le droit d'utiliser une autre que par là (vérifié par `npm run arch`) |
| `src/@vendor/interface/base-classes/` | les classes de base des commandes et handlers | même raison que la première ligne |

**Exemple** : [`cancel-payment.command.ts`](../src/app/payments/interface/commands/cancel-payment.command.ts) contient
une classe `CancelPaymentCommand` et un handler dont la seule ligne utile est `return this.service.execute(...)`. Le
vrai travail est dans [`cancel-payment.service.ts`](../src/app/payments/core/application/services/cancel-payment.service.ts).

## Carte du dépôt

| Dossier | Rôle | Fichier à lire en premier |
|---|---|---|
| `src/main.ts`, `main.notifier.ts`, `main.cycles.ts` | les trois programmes (API, notifier, clôtures), tous construits par `bootstrap.ts` | [`app.module.ts`](../src/app.module.ts) : quelles pièces chaque programme charge |
| `src/app/payments/` | envoyer, annuler, consulter un paiement ; récupérer les paiements en attente | [`initiate-payment.service.ts`](../src/app/payments/core/application/services/initiate-payment.service.ts) |
| `src/app/cycles/` | ouvrir, clôturer, régler un cycle ; limites et soldes | [`close-cycle.service.ts`](../src/app/cycles/core/application/services/close-cycle.service.ts) |
| `src/app/notifications/` | l'outbox et l'envoi des webhooks | [`deliver-due-events.service.ts`](../src/app/notifications/core/application/services/deliver-due-events.service.ts) |
| `src/app/participants/` | le registre des participants et leur gestion par le back-office | [`register-participant.service.ts`](../src/app/participants/core/application/services/register-participant.service.ts) |
| `src/app/auth/` | donner un jeton à un participant (`POST /v1/auth/token`), puis vérifier jetons et rôles sur chaque route | [`auth.guard.ts`](../src/app/auth/interface/guards/auth.guard.ts) |
| `src/app/audit/` | lire le journal d'audit | [`audit.controller.ts`](../src/app/audit/interface/controllers/audit.controller.ts) |
| `src/@vendor/` | le socle commun : erreurs, client Blnk, logger, crypto, config | [`blnk-ledger.adapter.ts`](../src/@vendor/infrastructure/adapters/ledger/blnk-ledger.adapter.ts) |
| `src/database/` | migrations SQL et participants de démo | [`seeds.ts`](../src/database/seeds.ts) |
| `tools/` | outils hors switch : génération de la clé du switch, simulateur qui reçoit les webhooks, banc de charge | [`participant-token.ts`](../tools/participant-token.ts) : comment un participant obtient son jeton |
| `tests/` | tests d'architecture, d'intégration, de bout en bout | [`tests/e2e/01-limit-concurrency.e2e-spec.ts`](../tests/e2e/01-limit-concurrency.e2e-spec.ts) |

## Obtenir un jeton

Le participant envoie `POST /v1/auth/token` avec `{ clientId, clientSecret }` (reçus à son inscription).
[`auth.controller.ts`](../src/app/auth/interface/controllers/auth.controller.ts) appelle
[`issue-token.service.ts`](../src/app/auth/core/application/services/issue-token.service.ts) : il vérifie que le
client est bien un participant, puis demande le jeton à Keycloak
([`keycloak-token.client.ts`](../src/app/auth/infrastructure/adapters/keycloak-token.client.ts), client credentials).
Réponse : `{ accessToken, tokenType: "Bearer", expiresIn: 300 }`. Le participant met ce jeton dans l'en-tête
`Authorization` de chaque appel.

## Suivre un paiement, fichier par fichier

Un participant envoie `POST /v1/payments` avec son jeton et une `Idempotency-Key`.

1. **Le guard vérifie qui appelle.** [`auth.guard.ts`](../src/app/auth/interface/guards/auth.guard.ts),
   méthode `canActivate` : vérification du jeton (`tokens.verify`), puis introspection Keycloak
   (`introspector.isActive`, pour couper un participant désactivé), puis le participant et ses rôles. Les détails
   techniques sont dans `auth/infrastructure/adapters/` (`jwt-verifier.ts`, `introspection.client.ts`).
2. **Le contrôleur lit la requête.** [`payments.controller.ts`](../src/app/payments/interface/controllers/payments.controller.ts),
   méthode `initiate` : il exige la clé d'idempotence, valide le corps (`parseInitiatePayment`), calcule l'empreinte de
   la requête, puis transmet. À la fin, il traduit le résultat en code HTTP (201, 202 ou 422).
3. **La commande et son handler transmettent.** `initiate-payment.command.ts` : simple passage au service.
4. **Le service fait les contrôles métier.** [`initiate-payment.service.ts`](../src/app/payments/core/application/services/initiate-payment.service.ts),
   méthode `execute` :
   - `replayIfKnown` : si la clé d'idempotence est déjà connue, renvoie la réponse d'origine (ou 409 si le corps
     diffère) ;
   - l'émetteur peut-il envoyer ? le récepteur existe-t-il ? les feature flags sont-ils actifs ?
   - **Tx1** : dans `gate.withCycle(...)`, le paiement est inséré en `RECEIVED` et rattaché au cycle ouvert ;
   - puis il passe la main à `resolve.execute(...)` pour l'écriture dans Blnk.
5. **Le second service écrit dans Blnk.** [`resolve-pending-payment.service.ts`](../src/app/payments/core/application/services/resolve-pending-payment.service.ts),
   méthode `execute` (**Tx2**) :
   - verrou partagé sur le cycle (`gate.withCycle`) ;
   - verrou « file avant Blnk » (`positionLock.withLock`) autour de `ledger.transfer(...)` ;
   - selon la réponse : `p.accept(...)` ou `p.reject('EXPOSURE_LIMIT_EXCEEDED')`, puis `outbox.enqueue(...)` dans la
     même transaction ;
   - si Blnk ne répond pas, l'erreur `LedgerUnavailableError` annule la transaction : le paiement reste `RECEIVED`.
6. **Le verrou de cycle, en SQL.** [`postgres-cycle-gate.ts`](../src/app/cycles/infrastructure/persistence/postgres-cycle-gate.ts) :
   `SELECT … FOR SHARE` pour un paiement, `FOR UPDATE` pour la bascule de clôture.
7. **Le verrou « file avant Blnk », en SQL.** [`postgres-position-lock.ts`](../src/app/payments/infrastructure/persistence/postgres-position-lock.ts) :
   `pg_advisory_lock` sur les deux participants, relâché juste après l'appel.
8. **L'appel à Blnk.** [`blnk-ledger.adapter.ts`](../src/@vendor/infrastructure/adapters/ledger/blnk-ledger.adapter.ts),
   méthode `transfer` : `skip_queue: true`, puis traduction de la réponse (201 appliquée, 400 fonds insuffisants,
   409 doublon).
9. **Les règles du paiement.** [`payment.entity.ts`](../src/app/payments/core/domain/entities/payment.entity.ts) :
   la machine à états (`accept`, `reject`, `cancel`…). Une transition interdite lève une erreur.

**Si Blnk était en panne** : le paiement est resté `RECEIVED`. Toutes les 5 s,
[`recovery.worker.ts`](../src/app/payments/interface/workers/recovery.worker.ts) appelle
[`recover-pending-payments.service.ts`](../src/app/payments/core/application/services/recover-pending-payments.service.ts),
qui relance l'étape 5 pour chaque paiement en attente.

## Suivre une clôture

Un opérateur appelle `POST /v1/admin/cycles/close`, ou le cron de 11 h et 17 h se déclenche
([`close-scheduler.ts`](../src/app/cycles/interface/workers/close-scheduler.ts)).

Tout se passe dans [`close-cycle.service.ts`](../src/app/cycles/core/application/services/close-cycle.service.ts) :

1. `provision.execute()` prépare le cycle suivant : un solde Blnk crédité de la limite pour chaque participant actif
   ([`provision-cycle.service.ts`](../src/app/cycles/core/application/services/provision-cycle.service.ts)).
2. `gate.withExclusiveCycle(...)` : la bascule. Le cycle N passe `CLOSING`, N+1 passe `OPEN`.
3. La méthode `resume` enchaîne les étapes suivantes. Chacune est enregistrée par `step(...)`, et `hasPassed(...)`
   permet de reprendre après un crash :
   - `ORPHANS_RESOLVED` : les paiements encore `RECEIVED` sont tranchés ;
   - `LIMITS_RELEASED` : écritures `limit-release`, les soldes deviennent les positions nettes ;
   - `RECONCILED` : méthode `reconcile`, qui compare Blnk aux paiements en base et vérifie que la somme vaut zéro ;
   - `FILE_EMITTED` : fichier de règlement ([`settlement-file.ts`](../src/app/cycles/core/application/services/settlement-file.ts)),
     cycle `CLOSED`, paiements `CLEARED`, événements dans l'outbox.

Le calcul de compensation lui-même tient en vingt lignes :
[`netting.ts`](../src/app/cycles/core/domain/services/netting.ts) (reçu − envoyé, et contrôle de la somme nulle).
Les noms des écritures Blnk sont dans [`ledger-references.ts`](../src/app/cycles/core/domain/ledger-references.ts).
Le règlement est dans [`settle-cycle.service.ts`](../src/app/cycles/core/application/services/settle-cycle.service.ts).

## Suivre un événement

1. Un service appelle `outbox.enqueue(...)` dans sa transaction. Côté SQL,
   [`outbox.repository.ts`](../src/app/notifications/infrastructure/persistence/repositories/outbox.repository.ts),
   méthode `enqueue` : un numéro croissant par participant, puis une ligne dans `outbox_events`.
2. Le notifier tourne en boucle (pause de 200 ms quand il n'y a rien) :
   [`notifier.worker.ts`](../src/app/notifications/interface/workers/notifier.worker.ts).
3. Il appelle [`deliver-due-events.service.ts`](../src/app/notifications/core/application/services/deliver-due-events.service.ts),
   qui prend les événements dus (`FOR UPDATE … SKIP LOCKED`) et les envoie
   ([`http-webhook-sender.ts`](../src/app/notifications/infrastructure/adapters/http-webhook-sender.ts), webhook
   signé).
4. En cas d'échec, [`retry.policy.ts`](../src/app/notifications/core/domain/policies/retry.policy.ts) décide du
   prochain essai (de 1 s à 1 h, `DEAD` après 24 h).

## Où trouver…

| Je cherche | C'est ici |
|---|---|
| la vérification de la limite | nulle part dans le switch : Blnk refuse. Voir `transfer` dans [`blnk-ledger.adapter.ts`](../src/@vendor/infrastructure/adapters/ledger/blnk-ledger.adapter.ts) |
| l'idempotence côté API | `replayIfKnown` dans [`initiate-payment.service.ts`](../src/app/payments/core/application/services/initiate-payment.service.ts), et la contrainte d'unicité dans les migrations |
| la liste des codes d'erreur et leur code HTTP | [`domain.error.ts`](../src/@vendor/domain/exception/domain.error.ts) et [`problem.filter.ts`](../src/@vendor/interface/filters/problem.filter.ts) |
| qui a le droit de voir quel paiement | [`payment-access.policy.ts`](../src/app/auth/core/domain/policies/payment-access.policy.ts) |
| le masquage des données sensibles dans les logs | [`redaction.ts`](../src/@vendor/infrastructure/adapters/logger/redaction.ts) |
| la configuration (variables d'environnement) | [`config.ts`](../src/@vendor/infrastructure/config/config.ts) |
| ce qui se passe au démarrage | [`startup.service.ts`](../src/startup.service.ts) : participants de démo, puis ouverture d'un cycle |
| les règles d'architecture | [`.dependency-cruiser.cjs`](../.dependency-cruiser.cjs) |
| les faux utilisés par les tests unitaires | [`tests/fakes/`](../tests/fakes/) (ledger, cycles, participants en mémoire) |

## Par où commencer

Lis ces cinq fichiers dans l'ordre. Ensemble, ils couvrent le cœur du projet :

1. [`netting.ts`](../src/app/cycles/core/domain/services/netting.ts) : la compensation, en vingt lignes.
2. [`payment.entity.ts`](../src/app/payments/core/domain/entities/payment.entity.ts) : les statuts d'un paiement.
3. [`initiate-payment.service.ts`](../src/app/payments/core/application/services/initiate-payment.service.ts) : la réception d'un paiement.
4. [`resolve-pending-payment.service.ts`](../src/app/payments/core/application/services/resolve-pending-payment.service.ts) : l'écriture dans Blnk.
5. [`close-cycle.service.ts`](../src/app/cycles/core/application/services/close-cycle.service.ts) : la clôture.

Puis un test de bout en bout, pour voir comment tout s'enchaîne vu de l'extérieur :
[`01-limit-concurrency.e2e-spec.ts`](../tests/e2e/01-limit-concurrency.e2e-spec.ts).
