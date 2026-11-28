# Switch de règlement multi-participants

Un switch de paiement pour transferts internationaux (remittance). Des participants (fintechs, opérateurs Mobile
Money, banques) s'envoient des paiements à travers lui. Chaque paiement est **accepté ou refusé en temps réel** sous
une limite d'exposition par cycle. L'argent est **réglé en net deux fois par jour**, à la clôture de chaque cycle.
Le modèle est celui d'une chambre de compensation : autorisation immédiate, compensation multilatérale, règlement
différé.

**Stack** : NestJS 11 (TypeScript) · PostgreSQL 17 / TypeORM · **Blnk** 0.15.6 (ledger) · **Keycloak** 26 ·
Unleash 6 (feature flags) · Loki / Alloy / Grafana (logs) · Docker Compose.

## Lancer

Prérequis : Docker (Desktop ou Engine) avec environ 6 Go alloués. Node 24 seulement pour lancer les tests et le
banc depuis l'hôte.

```bash
docker compose up -d --build --wait     # ou simplement : docker compose up
```

Au premier démarrage, `keygen` génère les clés de dev ES256 (switch et participants) dans un volume Docker, avec une
copie dans `./.dev-keys/` (ignoré par Git). Keycloak importe le realm, `flags-init` crée les flags Unleash, et
`switch-api` applique les migrations, amorce les 4 participants fictifs et ouvre le premier cycle. Aucune donnée ni
clé réelle.

| Service | URL hôte | Accès (dev uniquement) |
|---|---|---|
| API du switch | http://localhost:13000 | jetons Keycloak (voir ci-dessous) |
| Simulateur de participants | http://localhost:14000 | — |
| Keycloak | http://localhost:18080 | console `admin` / `admin` ; opérateurs `op-viewer`, `op-settlement`, `op-risk`, `op-auditor`, `op-admin` / `dev-only-password` |
| Unleash | http://localhost:14242 | `admin` / `unleash4all` |
| Grafana | http://localhost:13001 | lecture anonyme ; `admin` / `admin` |
| Loki | http://localhost:13100 | — |
| Blnk | http://localhost:15001 | `X-Blnk-Key: dev-blnk-key-change-me` |
| Postgres | localhost:15432 | `postgres` / `postgres` |

Les ports sont décalés (préfixe 1) pour ne pas entrer en conflit avec des services locaux courants (3000, 5432, 8080).

Participants fictifs : `alpha-pay` (fintech), `beta-mobile` (Mobile Money), `gamma-bank` (banque), et `delta-wallet`
(nouveau participant, bloqué tant que son flag d'onboarding est désactivé). Limite par défaut : 1 000 000 XOF par cycle.

## Tester

```bash
npm ci
npm test              # tests unitaires + garde d'architecture (dependency-cruiser)
npm run test:int      # intégration contre Postgres, Blnk et Keycloak de la pile
npm run test:e2e      # bout en bout contre la pile complète (environ 4 min)
npm run test:spike    # spike de concurrence sur Blnk seul
make bench            # mesures de performance (docs/performance.md)
```

## Parcours de restitution

Chaque vérification annoncée est couverte par un test automatisé, rejouable avec `npm run test:e2e -- <n°>` :

| # | Vérification | Test | À montrer en direct |
|---|---|---|---|
| 1 | 200 demandes simultanées près de la limite : la limite n'est jamais dépassée | `tests/e2e/01-limit-concurrency` | exactement 10 acceptées, 190 refusées, solde Blnk = 0 |
| 2 | Une requête valide rejouée n'a aucun effet nouveau | `02-replay` | 52 envois identiques donnent 1 paiement ; corps modifié → 401 ; horodatage de plus de 60 s → 401 |
| 3 | Arrêt brutal en plein traitement : aucun événement perdu | `03-crash-no-event-loss` | `SIGKILL` de l'API puis du notifier sous charge ; tous les événements arrivent au simulateur |
| 4 | Clôture pendant que des paiements arrivent | `04-close-under-load` | 20 paiements/s ; chaque paiement est dans exactement un cycle |
| 5 | Positions Blnk = fichier de règlement | `05-blnk-matches-file` | soldes Blnk (et historiques à l'heure de clôture) = fichier ; règlement → 0 |
| 6 | Participant désactivé dans Keycloak, sans redémarrage | `06-keycloak-disable` | refus en moins de 6 s avec le même jeton ; aucun redémarrage du conteneur |
| 7 | Consulter ou annuler le paiement d'un autre | `07-cross-participant` | 403, tentatives tracées dans `audit_log` |
| 8 | Opérateur sans le bon rôle | `08-operator-role` | `op-viewer` tente une clôture → 403 et ligne `DENIED` |
| 9 | Mesures reproductibles | `09-performance-smoke` + `make bench` | `docs/performance.md` |
| — | Désactiver une fonctionnalité en direct | `10-feature-flag-live` | Unleash : `payment-type.merchant` désactivé → 403 en moins de 5 s, sans déploiement |
| — | Retrouver un paiement dans les logs | `12-trace-payment-in-logs` | Grafana, tableau « Switch — exploitation », champ « Référence paiement » |
| — | Frontières entre fonctionnalités | `npm run arch` | ajouter un import `typeorm` dans un `core/application` → violation |
| — | Blnk indisponible pendant un paiement | `13-recovery` | 202, puis ACCEPTED une seule fois dès que Blnk revient |

Les collections **Bruno** (`bruno/`, environnement `local`) et **Postman**
(`postman/switch-reglement.postman_collection.json`, à importer) rejouent ces parcours à la main. Les requêtes des
participants sont signées par le simulateur, et le jeton opérateur se règle par la variable `operator`.
La collection Bruno s'exécute aussi dans la pile, sans rien installer : `make bruno`
(soit `docker compose --profile tools run --rm --build bruno`, environnement `docker`).

## Choix et architecture

- **Pourquoi NestJS** : modules et injection de dépendances adaptés aux ports et adaptateurs, écosystème mûr pour
  OIDC, CQRS et la planification, TypeScript strict de bout en bout. Go aurait donné plus de débit brut, mais le goulot
  mesuré est Blnk, pas le switch.
- **Architecture hexagonale par fonctionnalité + CQRS** (structure du gabarit `hexago-cqrs-event-sourcing-app`) :
  `src/@vendor` est le socle, `src/app/<feature>/{core,infrastructure,interface}`. Les frontières sont vérifiées par
  `dependency-cruiser` → [ADR-001](docs/adr/001-architecture-hexagonale-frontieres.md).
- **Blnk décide de la limite** : chaque position est une ligne de crédit par cycle, la limite porte sur la position
  nette, les transactions sont synchrones, et les références uniques rendent tout rejeu idempotent →
  [ADR-002](docs/adr/002-blnk-ligne-de-credit-et-limite.md).
- **Aucun paiement perdu entre deux cycles** : le paiement est rattaché au cycle dès sa réception, sous verrou
  partagé ; la bascule prend un verrou exclusif ; la clôture est une machine à états qu'on peut reprendre.
- **Aucun événement perdu** : outbox transactionnelle, puis webhooks signés au moins une fois (relances de 1 s à 1 h,
  DEAD après 24 h, rejeu par un opérateur), plus le rattrapage par `GET /v1/events?after=`.

| Document | Contenu |
|---|---|
| [docs/visite-du-code.md](docs/visite-du-code.md) | visite guidée du code : où est la logique, ce qu'on peut survoler, un paiement suivi fichier par fichier |
| [docs/architecture-diagram.md](docs/architecture-diagram.md) | diagramme d'architecture (une page, image SVG) |
| [docs/architecture.md](docs/architecture.md) | document d'architecture (2 pages) : ce qui casse à 40 participants et 500 paiements/s, ce qu'on change, règlement USDC, risques |
| [docs/openapi.yaml](docs/openapi.yaml) | contrat d'API (vérifié contre les contrôleurs par un test) |
| [docs/data-model.md](docs/data-model.md) | schéma de données (image SVG + source Mermaid) |
| [docs/status.md](docs/status.md) | statuts du paiement et du cycle (images SVG + source Mermaid) |
| [docs/sequence-payment.md](docs/sequence-payment.md) · [SVG](docs/sequence-payment.svg) | séquence d'un paiement avec les cas d'échec (image SVG + source Mermaid) |
| [docs/performance.md](docs/performance.md) | mesures, méthode, diagnostic |
| [docs/superpowers/specs](docs/superpowers/specs) · [plans](docs/superpowers/plans) | design et plan de construction |

## Sécurité

- **Participants** : OAuth2 client credentials, avec authentification du client par `private_key_jwt`. Chaque
  participant signe avec sa clé privée, et Keycloak lit sa clé publique depuis son JWKS. Aucun secret partagé.
- **Opérateurs** : authorization code + PKCE (client `backoffice`). Les tests automatisés utilisent un client
  `backoffice-e2e` à mot de passe, **réservé au dev**.
- **Jetons** : 5 minutes. Le switch vérifie la signature (JWKS), l'émetteur, l'audience `switch-api` et l'expiration,
  puis interroge l'introspection Keycloak (cache de 5 s). Désactiver un client ou un utilisateur coupe l'accès en
  5 secondes au plus. Si Keycloak est injoignable, le switch refuse (503) : il ne laisse jamais passer par défaut.
- **Intégrité et anti-rejeu** : chaque requête qui écrit est signée (JWS ES256 détaché sur la méthode, le chemin,
  l'horodatage, la clé d'idempotence et l'empreinte du corps). L'horodatage doit être à ±60 s, la clé d'idempotence
  est obligatoire et unique par émetteur.
- **Autorisation fine** :
  - rôles client `payments:send`, `payments:cancel`, `payments:read` ;
  - un participant ne voit que les paiements dont il est émetteur ou récepteur, et n'annule que ceux qu'il a émis ;
  - rôles opérateurs `ops-viewer`, `ops-settlement`, `ops-risk`, `ops-auditor`, `ops-admin` ;
  - tout refus est inscrit dans `audit_log`, en ajout seul (le rôle applicatif n'a pas le droit de faire `UPDATE` ni
    `DELETE`).
- **Webhooks** : signés avec la clé du switch (en-tête `X-Switch-Signature`), vérifiables via
  `/.well-known/jwks.json`.
- **Administration de Keycloak** : pour inscrire un participant, le switch crée son client par l'API
  d'administration, avec son propre client `switch-api` et sa clé (pas de secret). Son compte de service a donc les
  rôles `manage-clients` et `manage-users` du realm `switch`. C'est un droit large : en production, on le limiterait
  aux clients des participants (permissions fines de Keycloak) ou on le confierait à un service d'onboarding séparé.

## Inscrire un participant

`POST /v1/admin/participants` (rôle `ops-admin`) fait tout en une requête :

1. crée le client Keycloak du participant (`private_key_jwt` ES256, clé publique lue à `jwksUrl`, rôles
   `payments:send`, `payments:cancel`, `payments:read`) ;
2. enregistre sa fiche (limite par défaut 1 000 000 XOF) ;
3. lui crée un solde dans le cycle ouvert (et dans le suivant s'il est déjà préparé) : il peut payer et recevoir tout
   de suite, sans attendre la clôture.

Par défaut `onboardingGated` vaut `true` : il reçoit, mais n'envoie qu'une fois le flag `participant.onboarding` activé
pour lui dans Unleash. Les autres routes : `GET /v1/admin/participants` et `GET …/{code}` (consultation),
`PATCH …/{code}` (nom, webhook, clé publique ; `ops-admin`), `POST …/{code}/suspend` et `…/reactivate` (`ops-risk`),
`PUT …/{code}/limit` (`ops-risk`), `GET …/positions` et `GET …/{code}/position` (soldes du cycle ouvert, de tous ou
d'un seul).

Dans la démo, le simulateur crée la clé d'un nouveau code à la première demande : il suffit de donner
`jwksUrl = http://participant-sim:4000/participants/<code>/jwks`. Sur une pile démarrée avant cet ajout, lancer une
fois `sh infra/keycloak/grant-switch-admin.sh` (Keycloak n'importe `realm-switch.json` qu'à la création du realm).
Vérifié par `tests/e2e/14-register-participant`.

## Feature flags

Unleash auto-hébergé. L'environnement (`development` ou `production`) est porté par le jeton client, le ciblage par
participant par la contrainte `userId IN [...]`, et le switch relit la configuration toutes les 5 s. Si Unleash est
injoignable, le switch garde la dernière configuration connue, sinon tout est désactivé.

| Flag | Effet | Activé (dev) pour |
|---|---|---|
| `payment-type.merchant` | nouveau type de paiement `MERCHANT` | alpha-pay, beta-mobile |
| `participant.onboarding` | un nouveau participant peut envoyer | delta-wallet |
| `settlement.usdc` | instruction de règlement USDC (simulée) jointe au fichier | gamma-bank |

## Logs

- **Format** : JSON (pino) sur la sortie standard de chaque service. Chaque ligne porte `service`, `env`, `trace_id`,
  et le cas échéant `payment_ref`, `participant` et `cycle`. Le contexte W3C `traceparent` suit le paiement de l'API à
  l'outbox, puis au notifier et jusqu'au participant.
- **Sans donnée sensible** : en-têtes `Authorization`, signatures, assertions client et objets `payer`/`payee` sont
  masqués à la source (testé).
- **Où ils vont** : Docker → Alloy → **Loki**. Rétention : **30 jours** pour les logs d'exploitation. Le journal
  d'audit vit dans Postgres, en ajout seul : conservation visée de 10 ans (hypothèse à valider avec la conformité),
  archivage à froid au-delà d'un an (non construit).
- **Consulter** : Grafana (http://localhost:13001), tableau « Switch — exploitation ». On y trouve un panneau par
  référence de paiement (tous les services), un par trace, les erreurs par service, les accès refusés et les clôtures.
  En LogQL : `{app="switch"} | json | payment_ref="PAY-20261127-000123"`.

## Ce qui a été réellement testé

Dernière exécution complète, le 27/11/2026, sur une pile neuve (`docker compose down -v && docker compose up -d --build --wait`) :

| Suite | Résultat |
|---|---|
| `npm test` (unitaires + architecture + contrat OpenAPI) | 33 suites, 142 tests, 0 violation de dépendance |
| `npm run test:spike` | 2 tests |
| `npm run test:int` | 6 suites, 22 tests |
| `npm run test:e2e` | 13 suites, 18 tests, environ 2 min |

Le 28/11/2026, après l'ajout des routes participants, sur la pile de dev déjà démarrée (pas une pile neuve) :
`npm test` donne 38 suites, 165 tests, 0 violation de dépendance ; `npm run test:e2e` donne 14 suites, 19 tests, en
99 s. Les suites d'intégration et le spike n'ont pas été relancés.

Une exécution isolée du test de fumée de performance (09) a échoué une fois sur quatre juste après la remise à zéro de
la pile. Le message n'a pas été conservé, donc la cause n'est pas établie. Les exécutions suivantes et la suite
complète passent. Le test dépend de la charge de la machine.

- **Unitaires** : domaine (machines à états, compensation, politique d'accès, relances), services applicatifs sur des
  faux en mémoire, validation HTTP, signature, guard d'authentification, rédaction des logs, garde d'architecture,
  contrat OpenAPI.
- **Intégration** : schéma Postgres et droits, verrou de cycle, outbox (séquences, `SKIP LOCKED`, rejeu), adaptateur
  Blnk (doublons, fonds insuffisants, soldes historiques), jeton Keycloak `private_key_jwt`.
- **Bout en bout** : les 9 vérifications ci-dessus, plus les feature flags en direct, les positions et limites, la
  traçabilité dans Loki et la récupération après une panne de Blnk.
- **Collection Bruno** : exécutée dans la pile par `make bruno` (CLI officielle `@usebruno/cli` dans un conteneur).
  Les 15 requêtes passent ; avec l'opérateur par défaut (`op-settlement`), les trois actions réservées à `op-risk`
  et `op-auditor` renvoient 403, comme attendu. Les requêtes ajoutées ensuite ont été lancées seules, avec
  l'opérateur qui convient : liste, soldes, détail, modification et réactivation en 200, inscription en 201.
- **Collection Postman** : non lancée dans Postman. Ses scripts (signature des participants, jeton opérateur, tests
  de statut) ont été rejoués contre la pile locale avec un objet `pm` simulé : paiement signé accepté (201),
  consultation, position, liste des cycles, liste des participants et soldes en 200 ; détail d'un cycle et routes
  publiques en 200, rejeu outbox en 403 sans `op-admin` et 404 pour un événement inconnu ; inscription en 403 sans
  `op-admin`, 201, puis 409 pour le même code ; modification et réactivation en 200. Elle couvre les 26 routes de
  `docs/openapi.yaml` (27 requêtes : deux variantes d'envoi de paiement).

## Limites et écarts assumés

- **Débit** : entre 48 et 97 paiements/s avant saturation avec 3 participants, selon la charge de la machine
  (mesures du 27 et du 28/11), pour 20/s demandés aujourd'hui. Aucune erreur même au-delà : les requêtes attendent.
  Le p99 varie de 0,2 à 4 s selon l'exécution, parce que les écritures dans Blnk sont sérialisées sur des positions
  chaudes.
  Analyse et remède : `docs/performance.md` et `docs/architecture.md`.
- **Annulation au-delà de la limite** : elle peut pousser le récepteur au-delà de sa limite. Le droit d'annuler prime ;
  c'est tracé.
- **Annulation dont l'issue est inconnue** : si Blnk applique l'écriture inverse mais que sa réponse se perd
  (timeout), la base garde le paiement ACCEPTED. Le participant reçoit 503 et peut réessayer sans risque : la
  référence `cancel:{id}` donne un doublon, et le paiement devient CANCELLED. S'il ne réessaie pas, le rapprochement de
  clôture détecte l'écart et bloque le cycle en CLOSING, sans jamais émettre de fichier faux. Pour une réparation
  automatique, il faudrait un statut « annulation demandée », enregistré avant l'appel à Blnk et rejoué par la
  récupération.
- **Clôture opérateur synchrone** : la requête renvoie le cycle clos, et attend au plus 60 s les paiements encore en
  cours.
- **Règlement** : la confirmation est simulée par un opérateur, et l'USDC n'est qu'une instruction simulée.
- **Inscription d'un participant** : son client Keycloak est créé avant sa fiche. Si l'enregistrement de la fiche
  échoue ensuite, il reste un client Keycloak sans fiche ; réessayer la même inscription le met à jour et termine le
  travail. Si la création du solde dans le cycle ouvert échoue (Blnk indisponible), l'inscription reste valable
  (`openCycle: null`) et le solde est créé à la clôture suivante.
- **Suspension** : elle ne touche que le switch (le participant ne peut plus envoyer ni annuler, mais peut encore
  lire). Couper aussi le client Keycloak reste une action manuelle.
- **Postman** : la collection n'a pas été exécutée dans Postman lui-même (voir plus haut).

## Ce qui manque, et comment le faire

| Manque | Comment |
|---|---|
| Sous-soldes de position (débit d'un gros participant) | N soldes Blnk par participant et par cycle, avec des tranches de limite et un routage par hachage de la référence |
| Filtrage LBC/FT et listes de sanctions | port `ScreeningPort` appelé avant Tx1 ; refus `SCREENING_REJECTED` ; file de revue manuelle |
| Réconciliation avec l'agent de règlement | import du relevé de règlement, rapprochement Blnk (`/reconciliation`), écarts signalés |
| Clés en KMS et rotation | `SwitchKey` derrière un port de signature ; JWKS multi-`kid` ; rotation planifiée |
| Haute disponibilité | Postgres managé ou Patroni, Blnk ×2, plusieurs réplicas de l'API et du notifier |
| Traces distribuées | OpenTelemetry vers Tempo (le `traceparent` est déjà propagé partout) |
| Alertes | règles Loki/Grafana sur `cycle.reconciliation_failed`, `outbox DEAD > 0`, `payment.pending` prolongé |

## Avec deux semaines de plus

1. Les sous-soldes de position et un banc à 500 paiements/s sur une machine dédiée.
2. Tx2 découpée (époque de cycle à la place du verrou tenu pendant l'appel Blnk), et un relais de l'outbox vers
   NATS JetStream.
3. Le filtrage LBC/FT, les limites par paiement et par jour, et un statut `ON_HOLD` pour revue.
4. Un rail de règlement réel (adaptateur agent de règlement) et le rail USDC via un dépositaire, en bac à sable.
5. OpenTelemetry, des alertes et des runbooks d'exploitation (clôture bloquée, événements DEAD, Blnk lent).
6. Des tests de chaos automatisés (latence et coupures de Blnk, Keycloak et Postgres) en CI.

## Structure du dépôt

```
src/
  @vendor/              socle : domain, infrastructure (config, logger, ledger Blnk, flags, database, crypto), interface
  app/                  participants · auth · audit · cycles · payments · notifications
    <feature>/core/{domain,application}  infrastructure/  interface/  <feature>.module.ts  <feature>.provider.ts  index.ts
  database/             migrations, migrator, seeds
  app.module.ts  clearing.module.ts  main.ts  main.notifier.ts  main.cycles.ts
tools/                  keygen · participant-sim · flags-init · bench
tests/                  arch · integration · e2e · spike · support · fakes
infra/                  postgres · blnk · keycloak · loki · alloy · grafana
bruno/                  collection d'API (Bruno)
postman/                collection d'API (Postman v2.1)
docs/                   architecture, OpenAPI, modèle de données, statuts, séquence, performance, ADR, design et plan
```
