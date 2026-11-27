# Architecture

## Vue d'ensemble

```mermaid
flowchart LR
    subgraph Participants["Participants (simulés : participant-sim)"]
        PA[alpha-pay · beta-mobile · gamma-bank · delta-wallet]
    end
    subgraph Ops["Back-office"]
        OP[Opérateurs ops-*<br/>Bruno / API]
    end
    subgraph IdP["Keycloak (realm switch)"]
        KC[client credentials + private_key_jwt<br/>authorization code + PKCE<br/>introspection]
    end
    subgraph Switch["Switch (NestJS, une image, trois processus)"]
        API[switch-api<br/>paiements · annulation · positions<br/>back-office · flux d'événements]
        NOT[switch-notifier<br/>outbox → webhooks signés]
        CYC[switch-cycles<br/>récupération RECEIVED · clôtures planifiées]
    end
    subgraph Data["Données"]
        PG[(Postgres switch<br/>paiements · cycles · outbox · audit)]
        BL[Blnk 0.15<br/>positions · limites · compensation]
        BLDB[(Postgres blnk + Redis)]
    end
    UN[Unleash<br/>feature flags]
    subgraph Obs["Observabilité"]
        AL[Alloy] --> LO[(Loki 30 j)] --> GR[Grafana]
    end

    PA -- jeton --> KC
    OP -- jeton --> KC
    PA -- "requêtes signées ES256" --> API
    OP --> API
    API -- "JWKS + introspection (5 s)" --> KC
    API --> PG
    API -- "transactions synchrones skip_queue" --> BL
    CYC --> PG
    CYC --> BL
    NOT --> PG
    NOT -- "webhooks (au moins une fois)" --> PA
    API -. "flags (5 s)" .-> UN
    CYC -. flags .-> UN
    BL --> BLDB
    Switch -. "stdout JSON" .-> AL
```

**Frontières de code** (ADR-001) : `src/@vendor` (socle) et `src/app/<feature>/{core,infrastructure,interface}`
pour participants, auth, audit, cycles, payments et notifications. Les dépendances vont de `interface` et
`infrastructure` vers `core`, et d'une fonctionnalité à une autre uniquement par son `index.ts`. `dependency-cruiser`
le vérifie dans `npm test`.

**Décisions structurantes** (ADR-002) :
- Blnk décide seul de la limite. Chaque position de cycle est une ligne de crédit : solde = limite + position nette,
  et un découvert est interdit.
- Toute transition et ses événements sont écrits dans la même transaction (outbox transactionnelle).
- Le verrou de cycle empêche qu'un paiement soit écrit dans un cycle déjà basculé.

## Ce qui casse en premier à 40 participants et 500 paiements/s

Mesures à 3 participants (`docs/performance.md`) : saturation vers 48 paiements/s. Le goulot vient avant tout de
Blnk.

1. **Les positions chaudes dans Blnk : le premier mur.** Chaque paiement écrit sur deux soldes, que Blnk verrouille
   (Redis) ; en cas de collision, Blnk attend son verrou avec un délai de reprise d'environ 1 s. Le switch fait donc
   la queue avant Blnk (`PositionLock`), ce qui sérialise toutes les écritures touchant un même participant. À
   40 participants, la contention se répartit mieux. Mais un grand émetteur (un opérateur Mobile Money qui pèse 30 %
   du trafic, soit 150 paiements/s) reste plafonné par le temps de service de Blnk sur son seul solde : environ
   6–20 ms, soit 50 à 150 paiements/s au mieux. **C'est la première chose qui casse.**
2. **La transaction Postgres reste ouverte pendant l'appel à Blnk.** Le verrou partagé du cycle et le verrou de ligne
   du paiement occupent une connexion par paiement en vol. Avec 500/s × environ 20 ms, il faut environ 10 connexions
   en régime, mais la queue de latence de Blnk peut en immobiliser des centaines.
3. **L'outbox interrogée en boucle** (200 ms, un seul notifier) et la séquence par participant, verrouillée jusqu'au
   commit. Avec 1 000 événements/s, il faut paralléliser la livraison.
4. **L'introspection Keycloak à chaque nouveau jeton** (cache local de 5 s par processus). Avec plusieurs réplicas de
   l'API, chaque réplica interroge Keycloak.
5. **La clôture** : linéaire en nombre de participants. Avec 40 participants, compter environ 80 appels Blnk : c'est
   négligeable.

## Ce que je change

| Problème | Changement |
|---|---|
| Solde chaud d'un gros participant | **Sous-soldes de position** : la limite d'un participant est découpée en N tranches (N soldes Blnk) ; un paiement choisit une tranche par hachage de sa référence, débordement vers une autre en cas de refus. Le plafond d'exposition reste exact (somme des tranches), le débit est multiplié par N. Alternative : la voie « hot lane » de Blnk en mode file, au prix d'une décision asynchrone. |
| Connexion tenue pendant l'appel Blnk | Découper Tx2 : verrou de cycle remplacé par une **époque** (numéro de cycle lu à l'entrée, contrôlé au commit) ; appel Blnk hors transaction, puis commit court ; la récupération couvre déjà le crash entre les deux. PgBouncer en mode transaction. |
| Outbox en polling | `LISTEN/NOTIFY` pour réveiller le notifier, plusieurs notifiers (déjà sûrs grâce à `SKIP LOCKED`) ; au-delà, relais de l'outbox vers une file (Kafka/NATS JetStream) partitionnée par participant, la file restant alimentée depuis l'outbox (pas de double écriture). |
| Introspection | Cache partagé (Redis) indexé par `jti`, ou événements d'administration Keycloak (désactivation → révocation poussée) ; jetons courts conservés. |
| Montée en charge de l'API | Plusieurs réplicas sans état derrière un répartiteur ; migrations déjà protégées par verrou consultatif. Postgres en primaire + réplique de lecture pour les consultations. |

## Ajouter un règlement en USDC

Le flag `settlement.usdc` produit déjà, à la clôture, une **instruction USDC simulée** par participant activé :
conversion XOF → USDC au taux figé de la clôture, 6 décimales. En vrai :

1. **Adaptateur de rail** `SettlementRail` (port dans `cycles`). Un adaptateur « agent de règlement XOF » et un adaptateur
   « USDC » s'appuyant sur un dépositaire régulé (API Circle, Fireblocks…), qui détient les clés.
2. **Référentiel** par participant : adresse de règlement vérifiée (liste blanche), réseau (Ethereum, Solana…), choix
   du rail selon le flag.
3. **Taux** : fixé et signé à la clôture, inscrit dans le fichier de règlement ; l'écart de change appartient à un
   compte dédié dans Blnk.
4. **Confirmation** : la transaction n'est réglée qu'après le nombre de confirmations on-chain voulu, relevé par le
   webhook du dépositaire. Alors `settle` passe les écritures et le cycle devient `SETTLED`. En cas d'échec, une
   relance est possible, ou un repli sur le rail XOF.
5. **Ledger** : Blnk sait tenir une devise par solde (précision 1e6 pour l'USDC). Les écritures de règlement passent
   par un compte de conversion XOF ↔ USDC.

## Risques majeurs

**Réglementaires**
- **Agrément** : opérer un switch de paiement dans l'UEMOA suppose un agrément BCEAO (système de paiement,
  établissement de paiement ou de monnaie électronique). Les participants doivent être eux-mêmes agréés.
- **Stablecoins** : leur usage pour un règlement en zone UEMOA n'est pas autorisé à ce jour. Le règlement USDC ne
  peut viser que des flux transfrontaliers hors zone, et après validation juridique. Le flag permet de ne l'activer
  que là où c'est permis.
- **LBC/FT** : filtrage sur les listes de sanctions, déclarations de soupçon, conservation des données de transaction
  (10 ans, hypothèse à valider). Le switch transmet `payer` et `payee` sans les logger. Le filtrage reste à brancher.
- **Données personnelles et résidence** : loi ivoirienne 2013-450 et équivalents. Logs sans données personnelles,
  hébergement à situer dans la zone.

**Techniques**
- **Dépendance à Blnk (0.x)** : API et comportement peuvent changer (le format du doublon, par exemple), et sa queue
  de latence pilote la nôtre. Atténuation : version épinglée, adaptateur unique, tests de contrat (spike + intégration)
  rejoués à chaque montée de version.
- **Point unique de défaillance** : un seul Postgres et un seul Blnk dans cette pile. En production, il faut du HA
  (Patroni ou service managé) et Blnk en plusieurs instances derrière Redis.
- **Clés** : la clé du switch (private_key_jwt et signature des webhooks) et la clé d'API Blnk sont des fichiers
  ici. En production : KMS/HSM et rotation (le JWKS publié supporte plusieurs `kid`).
- **Annulation au-delà de la limite** : un émetteur peut, en annulant, pousser le récepteur au-delà de sa limite. C'est
  assumé et tracé (`limit.breached_by_cancellation`), mais à couvrir contractuellement.
- **Écart de rapprochement à la clôture** : la clôture s'arrête, sans fichier. Le cycle reste `CLOSING`, et une
  intervention humaine est requise (alerte sur `cycle.reconciliation_failed`).
