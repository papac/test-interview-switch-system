# Mesures de performance

## Ce qui est mesuré

Le chemin complet d'un paiement, tel qu'un participant le vit : `POST /v1/payments` avec un jeton (obtenu par
`POST /v1/auth/token`) et une clé d'idempotence unique. Le switch exécute alors toute sa chaîne :

1. vérification du JWT et introspection (avec cache) ;
2. Tx1 : enregistrement du paiement ;
3. Tx2 : verrou de cycle, écriture synchrone dans Blnk, outbox, puis commit.

Les mesures publiées plus bas ont été prises quand chaque requête était aussi signée (ES256, vérifiée par le switch).
Cette vérification a été retirée depuis ; elle ne coûtait qu'une fraction de milliseconde, alors que le goulot est
Blnk : les chiffres restent représentatifs, mais n'ont pas été remesurés.

La livraison des webhooks se fait en parallèle, par `switch-notifier`.

Le générateur suit un **modèle ouvert** : une requête toutes les `1000/rate` ms, qu'une réponse soit revenue ou non.
C'est ainsi qu'arrivent les paiements de participants indépendants. Les émetteurs et les récepteurs tournent entre les
3 participants. Pendant le banc, les limites d'exposition sont relevées : on mesure le débit, pas le refus de limite.

## Reproduire

```bash
docker compose up -d --build --wait           # pile complète
npm ci
npm run bench -- --scenario steady --rate 20 --duration 300   # régime nominal, 5 min
npm run bench -- --scenario ramp                              # paliers de 30 s : 20, 50, 100, 200, 400, 800 req/s
make bench                                                    # les deux
```

Les résultats bruts (JSON) sont écrits dans `bench-results/<date>-<scénario>.json`. Le test de fumée
`npm run test:e2e -- 09` vérifie en 15 s qu'à 20 req/s il n'y a aucune erreur, que le débit tient et que la médiane
reste sous 200 ms.

## Machine

| | |
|---|---|
| Hôte | Apple M1 Max, 64 Go, macOS (Darwin 25.6) |
| Docker | Docker Desktop, moteur 29.9.2, VM : 10 CPU, 7,7 Go |
| Logiciels | Node 24.11, Postgres 17, Blnk 0.15.6, Redis 7, Keycloak 26.4 |
| Bruit | d'autres conteneurs tournaient sur l'hôte pendant les mesures (Kubernetes local, RabbitMQ à ~55 % CPU) |

Toute la pile (switch, Blnk, Postgres partagé, Keycloak, Unleash, Loki…) tourne sur cette seule machine.

## Résultats (27/11/2026)

**Régime nominal : 20 paiements/s pendant 5 min (6 000 paiements)**

| Débit | Erreurs | p50 | p90 | p99 | max |
|---|---|---|---|---|---|
| 20,0 req/s | 0 | 34 ms | 713 ms | 4 069 ms | 6 106 ms |

Sur des exécutions de 30 s, le p50 reste stable (30 à 45 ms), mais le p99 varie entre 419 ms et 2,2 s d'une exécution
à l'autre.

**Montée en charge (paliers de 30 s)**

| Cible | Débit obtenu | Erreurs | p50 | p90 | p99 |
|---|---|---|---|---|---|
| 20 req/s | 19,9 | 0 | 36 ms | 815 ms | 1 555 ms |
| 50 req/s | 47,9 | 0 | 1 098 ms | 2 768 ms | 3 230 ms |

**Point de saturation : environ 48 paiements/s** avec 3 participants, soit 2,4 fois le volume actuel. Aucune erreur,
même au-delà : les requêtes attendent leur tour, aucune n'est perdue.

## Nouvelle montée en charge (28/11/2026)

Même machine, même commande (`npm run bench -- --scenario ramp`), sur la pile de dev qui tournait depuis plusieurs
heures. Résultat brut : `bench-results/2026-11-28T00-31-50-769Z-ramp.json`.

| Cible | Débit obtenu | Requêtes | Erreurs | p50 | p90 | p99 | max |
|---|---|---|---|---|---|---|---|
| 20 req/s | 20,0 | 600 | 0 | 22 ms | 49 ms | 163 ms | 331 ms |
| 50 req/s | 50,0 | 1 500 | 0 | 26 ms | 169 ms | 842 ms | 1 016 ms |
| 100 req/s | 96,6 | 3 000 | 0 | 162 ms | 1 456 ms | 2 054 ms | 2 140 ms |
| 200 req/s | 97,3 | 6 000 | 0 | 18,8 s | 29,1 s | 31,6 s | 31,7 s |

**Point de saturation : environ 97 paiements/s**, soit près de 5 fois le volume actuel. Sur les 11 100 paiements, il
n'y a eu aucune erreur (tous en 201). À 200 req/s demandées, le débit reste à 97/s : les requêtes en trop attendent
leur tour, d'où des latences de 20 à 30 s, mais aucune n'est perdue. Le banc s'arrête à ce palier, la saturation étant
atteinte.

Le débit est deux fois plus élevé que la veille. La cause n'a pas été isolée : le code des paiements n'a pas changé
entre les deux mesures, mais la machine était moins chargée (la veille, d'autres conteneurs tournaient, dont RabbitMQ à
~55 % CPU). Il faut donc lire ces chiffres comme une fourchette, 48 à 97 paiements/s selon la charge de l'hôte, et non
comme un gain du switch.

## Diagnostic

Le premier banc donnait un p99 de 1,9 s à 20 req/s. Deux causes ont été identifiées et corrigées.

1. **Rafales artificielles.** Le premier générateur (autocannon, `overallRate` réparti sur 50 connexions démarrées
   ensemble) envoyait des rafales synchronisées au lieu de 20 requêtes régulièrement espacées. Il a été remplacé par le
   générateur à modèle ouvert. Résultat : le p50 passe de 322 ms à 26 ms.
2. **Attente du verrou interne de Blnk.** En séquentiel, Blnk répond en 6 ms. Mais quand deux transactions touchent le
   même solde, la seconde attend le verrou Redis de Blnk avec un délai de reprise d'environ 1 s. Avec 3 participants,
   chaque paiement touche 2 des 3 positions, donc les collisions sont permanentes. Correctif : le switch fait la queue
   avant Blnk. Un verrou consultatif Postgres (`PositionLock`, pris sur les deux participants dans un ordre fixe) est
   tenu **uniquement pendant l'appel à Blnk**. Une première version tenait le verrou jusqu'au commit : elle saturait
   vers 20 req/s. Résultat : le p99 passe de 3,3 s à 0,4–0,6 s sur des exécutions propres. Blnk reste seul juge de la
   limite : ce verrou ne lit aucun solde.

**Limite qui demeure (structurelle).** Avec 3 participants, tout paiement partage une position avec tous les autres.
Les écritures dans Blnk sont donc entièrement sérialisées. La queue de latence reflète alors celle de Blnk lui-même :
ses logs indiquent un p99 de 99 ms et un maximum de 853 ms, sans contention, puisque le switch sérialise en amont.
Chaque appel lent bloque la file : le p99 de bout en bout s'envole alors que la médiane reste basse. Le débit maximal
vaut environ 1 / (temps de la section sérialisée), soit à peu près 20 ms : l'appel Blnk plus les allers-retours de
verrou. Cela donne bien les 48 req/s mesurés.

Ce qui change pour aller au-delà (40 participants, 500 paiements/s) est décrit dans `docs/architecture.md` :
sous-soldes de position avec tranches de limite, voie « hot lane » de Blnk ou réservation locale avec règlement
asynchrone dans Blnk.

## Ce qui n'est pas mesuré

- La livraison des webhooks de bout en bout (latence notifier → participant). Les tests e2e 03 et 12 vérifient
  seulement qu'aucun événement n'est perdu.
- Les clôtures sous charge : l'e2e 04 vérifie leur justesse, pas leur durée (environ 1 s pour 3 participants).
- Une machine dédiée, sans bruit. Les chiffres ci-dessus sont ceux d'un poste de développement partagé.
