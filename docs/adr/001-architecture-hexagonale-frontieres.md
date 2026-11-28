# ADR-001 — Architecture hexagonale par fonctionnalité, CQRS, et frontières vérifiées

- Statut : accepté
- Date : 2026-11-27

## Contexte

Le sujet impose une Clean Architecture organisée par fonctionnalité : dans chaque fonctionnalité, les règles du
switch ne dépendent ni du framework, ni du transport, ni du stockage. Le porteur du projet a demandé d'aligner la
structure sur son gabarit `hexago-cqrs-event-sourcing-app`.

## Décision

```
src/@vendor/                  socle générique : domain (exceptions, ports, value objects), infrastructure (config,
                              logger, ledger Blnk, flags, database, crypto), interface (bases CQRS, filtres)
src/app/<feature>/
  core/domain/                entités, politiques, services de domaine — TypeScript pur
  core/application/           ports + services applicatifs — sans framework
  infrastructure/             adaptateurs : persistence (TypeORM/SQL), adapters (Keycloak, webhooks…)
  interface/                  contrôleurs HTTP, commandes et requêtes CQRS (@nestjs/cqrs), guards, workers
  <feature>.module.ts / .provider.ts / index.ts
src/database/                 migrations, migrator, seeds
src/clearing.module.ts        racine de composition cycles ↔ payments
```

Le flux est le suivant : contrôleur → `CommandBus` / `QueryBus` → gestionnaire (interface) → service applicatif
(core) → ports → adaptateurs (infrastructure). Les services sont construits par des fabriques (`*.provider.ts`) qui
injectent les ports. Le cœur ne connaît pas Nest.

**Frontières vérifiées automatiquement** (`.dependency-cruiser.cjs`, exécuté par `npm test`) :

| Règle | Interdit |
|---|---|
| `domain-is-pure` | `core/domain` → autre chose que son domaine et `@vendor/domain` |
| `vendor-domain-is-pure` | `@vendor/domain` → framework ou couches externes |
| `application-no-infra` | `core/application` → `infrastructure`, `interface`, `@nestjs`, `typeorm`, `pg`, `undici`, `jose`… |
| `features-via-index` | `app/X` → `app/Y/**` sauf `app/Y/index.ts` |
| `vendor-not-app` | socle → fonctionnalité |
| `no-circular` | toute dépendance circulaire |

Des fixtures volontairement fautives (`tests/arch/fixtures`) prouvent que les règles détectent bien les violations.
**Démonstration en restitution** : ajouter `import { DataSource } from 'typeorm'` dans un fichier de
`core/application`, lancer `npm run arch`, la violation `application-no-infra` apparaît.

Quand deux fonctionnalités dépendraient l'une de l'autre, le port appartient à celle qui a le besoin, et le câblage
se fait dans une racine de composition. Exemple : cycles a besoin des paiements d'un cycle pour clôturer, mais
payments utilise le verrou de cycle. Le port `PaymentsOfCycle` est donc défini dans cycles, implémenté dans payments,
et câblé dans `src/clearing.module.ts`. De même, auth a besoin de retrouver un participant à partir d'un jeton, et
participants utilise les décorateurs d'auth sur ses routes : le port `ParticipantLookup` est donc défini dans auth et
fourni par participants. Enfin, après une inscription, participants envoie `JoinOpenCycleCommand`, une commande qu'il
déclare et que cycles traite : participants n'a pas à connaître cycles.

## Écarts assumés (performance et pragmatisme)

1. **Verrou de cycle en Postgres** (`SELECT … FOR SHARE / FOR UPDATE`), caché derrière le port `CycleGate`. C'est un
   détail de stockage qui dicte la frontière transactionnelle d'un cas d'usage. La transaction reste ouverte pendant
   l'appel à Blnk : c'est le prix de la garantie « aucun paiement écrit dans un cycle après sa bascule ».
2. **`PositionLock`** (verrou consultatif Postgres pendant l'appel Blnk) : un mécanisme de performance qui remonte
   jusqu'au service applicatif. Il est mesuré et justifié dans `docs/performance.md`.
3. **Exceptions typées plutôt que `Result<T, E>`** (contrairement au gabarit) : les codes `DomainError` sont stables
   et convertis en problem+json par un seul filtre.
4. **Lectures directes** : les positions sont lues dans Blnk, et l'audit est lu depuis le dépôt, sans passer par le
   domaine. Ce sont des modèles de lecture.
5. **Événements par outbox transactionnelle, pas par sagas en mémoire** : un événement ne doit pas être perdu si le
   processus est tué (vérification n°3).
6. **`cycle_balances.granted_limit`** en base : le paramètre de limite du cycle, nécessaire pour reprendre l'octroi à
   la clôture. C'est la seule valeur monétaire stockée côté switch, et elle est le miroir d'une écriture Blnk.

## Conséquences

- Le cœur est testable sans base (tests unitaires sur des faux en mémoire), et les adaptateurs ont leurs tests
  d'intégration contre la vraie pile.
- Toute nouvelle dépendance non conforme fait échouer `npm test`.
- Il faut un peu plus de fichiers par fonctionnalité que dans un projet NestJS « à plat ».
