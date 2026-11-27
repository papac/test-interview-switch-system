# Switch de règlement — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construire le switch de paiement multi-participants décrit dans le design : acceptation temps réel sous limite d'exposition tenue dans Blnk, annulation, notifications sans perte, clôture et règlement en net deux fois par jour, avec Keycloak, Unleash, logs Loki et les neuf preuves du jury.

**Architecture:** Une base de code NestJS (TypeScript), trois processus (`switch-api`, `switch-notifier`, `switch-cycles`), Clean Architecture par fonctionnalité (`domain` / `application` / `infrastructure`) vérifiée par dependency-cruiser. Blnk tient toutes les positions (ligne de crédit par cycle, transactions synchrones `skip_queue`), Postgres tient les faits métier et l'outbox.

**Tech Stack:** Node 24, NestJS 11, TypeORM 0.3 (Postgres 17), `jose`, `nestjs-pino`, `unleash-client`, `@nestjs/schedule`, `@nestjs/swagger`, `zod`, `undici`, Jest, `autocannon`, dependency-cruiser. Compose : Blnk `ghcr.io/blnkfinance/blnk:0.15.6`, Redis 7, Keycloak 26, Unleash 6, Loki, Alloy, Grafana.

**Spec:** `docs/superpowers/specs/2026-11-27-switch-reglement-design.md` — lire les deux documents. Le plan cite les sections du design par `§n`.

## Global Constraints

- Le switch ne stocke **aucun solde ni compteur d'exposition**. Seule exception documentée : `cycle_balances.granted_limit` (paramètre de limite du cycle, miroir d'une écriture Blnk).
- Montants : entiers XOF (`bigint` en base et en domaine, `precise_amount` + `precision: 1` vers Blnk). Plafond unitaire `MAX_PAYMENT_AMOUNT=5000000`.
- Noms fictifs uniquement : `alpha-pay` (FINTECH), `beta-mobile` (MMO), `gamma-bank` (BANK), `delta-wallet` (FINTECH, `onboarding_gated=true`). Limite par défaut : `1000000` XOF.
- Références Blnk déterministes (tableau §6) : `limit:{cycleSeq}:{code}`, `limit-adj:{cycleSeq}:{code}:{n}`, `pay:{paymentId}`, `cancel:{paymentId}`, `limit-release:{cycleSeq}:{code}`, `settle:{cycleSeq}:{code}`. Soldes internes : indicateurs `@limits`, `@settlement-{cycleSeq}`.
- Domaine et application : aucun import de `@nestjs/*`, `typeorm`, client HTTP. Les fonctionnalités ne s'importent que via leur `index.ts`.
- Codes d'erreur stables (problem+json) : `EXPOSURE_LIMIT_EXCEEDED`, `IDEMPOTENCY_CONFLICT`, `INVALID_SIGNATURE`, `REQUEST_EXPIRED`, `CYCLE_CLOSED`, `FEATURE_DISABLED`, `FORBIDDEN`, `INVALID_RECEIVER`, `RECEIVER_UNAVAILABLE`, `VALIDATION_FAILED`, `UNAUTHENTICATED`, `AUTH_UNAVAILABLE`.
- Statuts paiement : `RECEIVED, ACCEPTED, REJECTED, FAILED, CANCELLED, CLEARED, SETTLED`. Statuts cycle : `PENDING, OPEN, CLOSING, CLOSED, SETTLED`.
- Fenêtre d'horodatage des requêtes signées : ±60 s. Cache d'introspection : 5 s. Jetons d'accès : 300 s. Rafraîchissement Unleash : 5 s.
- Clôtures planifiées : `CYCLE_CLOSE_CRON="0 11,17 * * *"` (UTC).
- Rétention : Loki 30 jours (`720h`).
- Ports hôte : switch-api 3000, participant-sim 4000, keycloak 8080, blnk 5001, unleash 4242, grafana 3001, postgres 5432.
- Keycloak : `KC_HOSTNAME=http://localhost:8080` + `KC_HOSTNAME_BACKCHANNEL_DYNAMIC=true` pour que l'émetteur (`iss`) soit identique depuis l'hôte et les conteneurs ; les conteneurs joignent Keycloak par `http://keycloak:8080`.
- Aucune clé commitée : `keygen` génère les clés ES256 dans le volume `keys` et dans `./.dev-keys/` (gitignoré).
- Messages de commit en français, préfixes conventionnels (`feat:`, `test:`, `docs:`, `chore:`, `perf:`).

**Écarts assumés par rapport au design** (à reporter dans le README) :
- Récupération des orphelins (§8.4) : pas de recherche par référence ; la transaction est **re-postée avec la même référence** sous le verrou du cycle. Réponse « doublon » = déjà appliquée ; sinon elle s'applique maintenant. Le `cycle_id` du paiement est fixé dès la réception (Tx1, sous `FOR SHARE` du cycle).
- Écritures de clôture et de règlement : transferts synchrones unitaires, idempotents par référence, au lieu de `POST /transactions/bulk` (le bulk est asynchrone par défaut ; à 3–40 participants, l'unitaire suffit).
- Bench : `autocannon` (Node) au lieu de k6, pour réutiliser le code de signature ES256 des participants.
- Participant ajouté en cours de cycle (§16) : non construit ; les participants sont amorcés au démarrage. Listé dans « ce qui manque ».

## Review Focus

1. **Blnk lent ou indisponible pendant un paiement** → réponse `202 RECEIVED`, jamais de double écriture ; la récupération tranche ensuite. Tests : Task 12 (`returns 202 and leaves RECEIVED when ledger is unavailable`) et Task 13 (`re-post with same reference resolves to ACCEPTED on DUPLICATE`).
2. **Keycloak injoignable pour l'introspection** → refus fermé `503 AUTH_UNAVAILABLE`, jamais d'acceptation par défaut. Test : Task 9 (`fails closed when introspection is unreachable`).
3. **Unleash injoignable au démarrage** → le switch démarre, `TRANSFER` fonctionne, les fonctionnalités sous flag sont désactivées. Test : Task 15 (`returns false for every flag when Unleash is unreachable`).
4. **Deux clôtures déclenchées en même temps** → une seule s'exécute, l'autre reçoit `409`. Test : Task 14 (`rejects a second close while one is CLOSING`).
5. **Montant malformé** (chaîne, décimal, négatif, zéro, > plafond, > 2^53) → `400 VALIDATION_FAILED` sans écriture. Test : Task 12 (`rejects malformed amounts`).

---

## Structure des fichiers

```
docker-compose.yml  Makefile  .env.example  .gitignore  Dockerfile
package.json  tsconfig.json  tsconfig.build.json  jest.config.ts  .dependency-cruiser.cjs
infra/
  postgres/init.sql                      bases switch, switch_test, keycloak, blnk, unleash
  blnk/blnk.json
  keycloak/realm-switch.json
  loki/loki.yaml  alloy/config.alloy  grafana/provisioning/{datasources,dashboards}/…
src/
  shared/kernel/        money.ts ids.ts clock.ts domain-error.ts index.ts
  shared/ports/         ledger.port.ts feature-flags.port.ts transaction-runner.port.ts index.ts
  shared/infrastructure/
    config/  logger/  database/  ledger/  flags/  http/  crypto/
  features/
    participants/ auth/ audit/ notifications/ cycles/ payments/
      {domain,application,infrastructure}/…  index.ts
  apps/api.main.ts  apps/notifier.main.ts  apps/cycles.main.ts  apps/app.module.ts
tools/
  keygen/  participant-sim/  flags-init/  openapi/  bench/
test/
  support/  spike/  integration/  e2e/  arch/
bruno/  docs/
```

Commandes de test :
- `npm test` — tests unitaires (`src/**/*.spec.ts`, `test/arch/**/*.spec.ts`) + `npm run arch`.
- `npm run test:int` — intégration contre Postgres/Blnk/Keycloak de la pile (base `switch_test`).
- `npm run test:e2e` — bout en bout contre la pile complète (`docker compose up -d --build --wait` préalable).

---

### Task 1 : Socle, Compose minimal et spike Blnk (valide l'approche A)

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsconfig.build.json`, `jest.config.ts`, `.gitignore`, `.env.example`, `Makefile`, `docker-compose.yml` (services `postgres`, `redis`, `blnk-server`, `blnk-worker`), `infra/postgres/init.sql`, `infra/blnk/blnk.json`
- Test: `test/spike/blnk-concurrency.e2e-spec.ts`

**Interfaces:**
- Produces: scripts npm `build`, `test`, `test:int`, `test:e2e`, `test:spike`, `arch`, `lint`.

- [ ] **Step 1 : Socle** — NestJS 11 + TypeScript strict (`strict: true`, `noUncheckedIndexedAccess: true`), Jest avec `ts-jest`, projets Jest `unit` (`src/**/*.spec.ts`, `test/arch/**/*.spec.ts`), `int` (`test/integration/**/*.int-spec.ts`), `e2e` (`test/e2e/**/*.e2e-spec.ts`, `testTimeout: 180000`, `maxWorkers: 1`), `spike` (`test/spike/**`). `.gitignore` : `node_modules`, `dist`, `.dev-keys`, `.env`, `bench-results`.
- [ ] **Step 2 : Compose minimal** — `postgres:17` avec `init.sql` créant les bases `switch`, `switch_test`, `keycloak`, `blnk`, `unleash` ; `redis:7` ; `blnk-server` (`blnk migrate up && blnk start`, port 5001) et `blnk-worker` (`blnk workers`) sur `ghcr.io/blnkfinance/blnk:0.15.6`, `blnk.json` monté, `server.secure: true`, clé de dev via `BLNK_SERVER_SECRET_KEY`, `BLNK_TRANSACTION_LOCK_WAIT_TIMEOUT=30`. Healthcheck sur chaque service.
- [ ] **Step 3 : Écrire le spike**

```ts
it('never lets 200 concurrent skip_queue debits exceed the funded amount', async () => {
  // ledger + 2 soldes XOF ; finance A de 10_000 depuis "@spike-limits" (allow_overdraft: true)
  // 200 POST /transactions en parallèle : 1_000 de A vers B, skip_queue: true, allow_overdraft: false, références uniques
  expect(applied).toHaveLength(10);
  expect(rejected).toHaveLength(190);          // 400 TXN_INSUFFICIENT_FUNDS (ou erreur de verrou → documenter)
  expect(await balanceOf(A)).toBe(0n);
  expect(await balanceOf(B)).toBe(10_000n);
});
it('treats a re-posted reference as duplicate without moving money twice', async () => {
  // même transaction (même reference) postée deux fois, skip_queue
  // consigner dans un commentaire la réponse exacte du 2e POST (code + corps) : elle fixe le mapping DUPLICATE du Task 5
  expect(balanceDelta).toBe(1_000n);
});
```

- [ ] **Step 4 : Lancer** — `docker compose up -d --wait && npm run test:spike` → PASS. **Si le premier test échoue, s'arrêter et prévenir : bascule vers l'approche B (design §4).**
- [ ] **Step 5 : Commit** — `chore: socle NestJS, compose minimal et spike de concurrence Blnk`

### Task 2 : Noyau partagé, ports et garde d'architecture

**Files:**
- Create: `src/shared/kernel/{money.ts,ids.ts,clock.ts,domain-error.ts,index.ts}`, `src/shared/ports/{ledger.port.ts,feature-flags.port.ts,transaction-runner.port.ts,index.ts}`, `.dependency-cruiser.cjs`, `test/arch/fixtures/features/demo/domain/forbidden.ts` (exclu du build)
- Test: `src/shared/kernel/money.spec.ts`, `test/arch/arch.spec.ts`

**Interfaces:**
- Produces:
  - `type Currency = 'XOF'` ; `const MAX_PAYMENT_AMOUNT = 5_000_000n` ; `parseAmount(raw: unknown): bigint` (lève `DomainError('VALIDATION_FAILED')` si pas un `number` entier sûr, ≤ 0, ou > plafond).
  - `newId(): string` (UUIDv7, paquet `uuid`) ; `paymentReference(seq: number, at: Date): string` → `PAY-YYYYMMDD-000123` (seq = séquence Postgres `payment_ref_seq`).
  - `interface Clock { now(): Date }`, `SystemClock`, `FixedClock`.
  - `class DomainError extends Error { constructor(readonly code: ErrorCode, message?: string, readonly details?: Record<string, unknown>) }` ; `type ErrorCode` = codes des Global Constraints + `INVALID_TRANSITION`, `NOT_FOUND`.
  - `ledger.port.ts` :
    ```ts
    export interface LedgerTransfer { reference: string; amount: bigint; source: string; destination: string;
      allowOverdraft: boolean; metadata: Record<string, string> }   // source/destination : id de solde ou indicateur "@x"
    export type TransferOutcome = { kind: 'APPLIED'; ledgerTxnId: string } | { kind: 'INSUFFICIENT_FUNDS' } | { kind: 'DUPLICATE' };
    export class LedgerUnavailableError extends Error {}
    export interface LedgerPort {
      ensureLedger(name: string): Promise<string>;
      createBalance(ledgerId: string, metadata: Record<string, string>): Promise<string>;
      transfer(t: LedgerTransfer): Promise<TransferOutcome>;   // LedgerUnavailableError sur timeout / 5xx / réseau
      getBalance(balanceId: string): Promise<bigint>;
      getBalanceAt(balanceId: string, at: Date): Promise<bigint>;
    }
    export const LEDGER = Symbol('LEDGER');
    ```
  - `feature-flags.port.ts` : `type FlagName = 'payment-type.merchant' | 'participant.onboarding' | 'settlement.usdc'` ; `interface FeatureFlags { isEnabled(flag: FlagName, ctx: { participantCode: string }): boolean }` ; `FEATURE_FLAGS`.
  - `transaction-runner.port.ts` : `interface TransactionRunner { run<T>(fn: () => Promise<T>): Promise<T> }` (transaction courante portée par AsyncLocalStorage ; appel imbriqué = même transaction) ; `TRANSACTION_RUNNER`.

- [ ] **Step 1 : Tests** — `money.spec.ts` : `parseAmount(1000)` → `1000n` ; rejette `'1000'`, `10.5`, `0`, `-5`, `5_000_001`, `2 ** 53 + 2` avec `VALIDATION_FAILED`. `arch.spec.ts` : `depcruise src` → 0 violation ; `depcruise test/arch/fixtures` (un `domain/` qui importe `typeorm`) → violation `domain-is-pure`.
- [ ] **Step 2 : Lancer** — `npm test` → FAIL.
- [ ] **Step 3 : Implémenter** noyau, ports et règles : `domain-is-pure` (domain → domain + `shared/kernel`), `application-no-infra` (application ↛ `infrastructure`, `@nestjs/*`, `typeorm`, `undici`, `pg`), `features-via-index` (`features/X/**` → `features/Y/**` interdit sauf `features/Y/index.ts`), `no-circular`. Script `npm run arch`.
- [ ] **Step 4 : Lancer** — `npm test` → PASS.
- [ ] **Step 5 : Commit** — `feat: noyau partagé, ports et garde d'architecture`

### Task 3 : Configuration, logs structurés et rédaction

**Files:**
- Create: `src/shared/infrastructure/config/config.ts`, `src/shared/infrastructure/logger/{logger.module.ts,redaction.ts,context.ts}`, `src/shared/infrastructure/http/problem.filter.ts`
- Test: `src/shared/infrastructure/logger/redaction.spec.ts`, `src/shared/infrastructure/http/problem.filter.spec.ts`

**Interfaces:**
- Produces:
  - `loadConfig(env = process.env): AppConfig` (`zod`) : `serviceName`, `appEnv`, `databaseUrl`, `blnkUrl`, `blnkApiKey`, `keycloakIssuer`, `keycloakInternalUrl`, `switchKeyPath`, `unleashUrl`, `unleashToken`, `cycleCloseCron`, `introspectionCacheMs=5000`, `signatureWindowSec=60`, `usdcXofRate=600`.
  - `context.ts` (AsyncLocalStorage) : `runWithContext(ctx: Partial<LogFields>, fn)`, `setLogField(key, value)`, `currentContext(): Partial<LogFields>` ; `LogFields = { trace_id, span_id, traceparent, payment_ref, participant, cycle }`. Le mixin pino ajoute ces champs + `service`, `env` à chaque ligne.
  - `REDACT_PATHS: string[]` (en-têtes `authorization`, `x-signature`, `cookie`, champs `payer.*`, `payee.*`, `client_assertion`, `access_token`) ; `maskPii(value: string): string` (garde les 2 derniers caractères).
  - `ProblemFilter` : `DomainError` → `application/problem+json` `{ type, title, status, code, detail, traceId }` ; statuts : `VALIDATION_FAILED` 400 ; `UNAUTHENTICATED`, `INVALID_SIGNATURE`, `REQUEST_EXPIRED` 401 ; `FORBIDDEN`, `FEATURE_DISABLED` 403 ; `NOT_FOUND` 404 ; `IDEMPOTENCY_CONFLICT`, `CYCLE_CLOSED`, `INVALID_TRANSITION` 409 ; `EXPOSURE_LIMIT_EXCEEDED`, `INVALID_RECEIVER`, `RECEIVER_UNAVAILABLE` 422 ; `AUTH_UNAVAILABLE` 503 ; autre → 500 sans détail interne.

- [ ] **Step 1 : Tests** — `redaction.spec.ts` : logger un objet avec `req.headers.authorization`, `req.headers["x-signature"]`, `payer.name`, `payer.phone`, `payee.account` → la sortie JSON capturée ne contient aucune valeur brute ; `payment_ref` et `trace_id` présents quand posés via `runWithContext`. `problem.filter.spec.ts` : `DomainError('EXPOSURE_LIMIT_EXCEEDED')` → 422, `content-type: application/problem+json`, corps avec `code`.
- [ ] **Step 2 : Lancer** — `npm test` → FAIL.
- [ ] **Step 3 : Implémenter** avec `nestjs-pino` (`redact: { paths: REDACT_PATHS, censor: '[REDACTED]' }`) ; trace id repris du `traceparent` entrant, sinon généré (format W3C).
- [ ] **Step 4 : Lancer** — `npm test` → PASS.
- [ ] **Step 5 : Commit** — `feat: configuration, logs JSON corrélés et rédaction des données sensibles`

### Task 4 : Base de données, migration initiale et runner transactionnel

**Files:**
- Create: `src/shared/infrastructure/database/{data-source.ts,transaction-runner.ts,database.module.ts}`, `src/shared/infrastructure/database/migrations/1764230400000-initial.ts`, `test/integration/setup.ts`
- Test: `test/integration/schema.int-spec.ts`

**Interfaces:**
- Produces:
  - Tables du design §7, plus `participant_event_seq(participant_id PK, last_seq bigint)`, `outbox_events.payment_ref`, séquence `payment_ref_seq`. Colonnes notables : `payments.cycle_id NOT NULL`, `payments.payer jsonb`, `payments.payee jsonb`, `participants.onboarding_gated boolean`, `participants.exposure_limit bigint`, `cycle_balances(cycle_id, participant_id, blnk_balance_id, granted_limit bigint, limit_adjustments int, PK(cycle_id, participant_id))`, `cycles.closing_step text NULL`.
  - Contraintes : `UNIQUE (sender_id, idempotency_key)` ; index unique partiel `ON cycles ((true)) WHERE status = 'OPEN'` et idem `WHERE status = 'CLOSING'` ; index `payments(status, created_at)`, `payments(cycle_id)`, `outbox_events(status, next_attempt_at)`, `outbox_events(participant_id, seq)`.
  - Rôles : la migration crée `switch_app` (connexion applicative) avec `SELECT, INSERT, UPDATE, DELETE` sur toutes les tables sauf `audit_log` (`SELECT, INSERT` uniquement). Les migrations tournent avec le rôle propriétaire (`MIGRATIONS_DATABASE_URL`).
  - `TypeOrmTransactionRunner implements TransactionRunner` ; `currentManager(ds: DataSource): EntityManager` (manager de la transaction ALS, sinon `ds.manager`). Pool : `max: 50`.

- [ ] **Step 1 : Test** — `schema.int-spec.ts` (base `switch_test`, migrations dans `setup.ts`) : deux cycles `OPEN` → erreur d'unicité ; deux paiements même `(sender_id, idempotency_key)` → erreur ; en `switch_app`, `UPDATE audit_log` → `permission denied` ; `runner.run` imbriqué puis exception interne → rien n'est écrit.
- [ ] **Step 2 : Lancer** — `npm run test:int` → FAIL.
- [ ] **Step 3 : Implémenter** (migrations SQL explicites, `synchronize: false`).
- [ ] **Step 4 : Lancer** — `npm run test:int` → PASS.
- [ ] **Step 5 : Commit** — `feat: schéma Postgres, migration initiale et runner transactionnel`

### Task 5 : Adaptateur ledger Blnk

**Files:**
- Create: `src/shared/infrastructure/ledger/{blnk-ledger.adapter.ts,ledger.module.ts}`
- Test: `test/integration/blnk-ledger.int-spec.ts`

**Interfaces:**
- Consumes: `LedgerPort`, `LedgerTransfer`, `TransferOutcome`, `LedgerUnavailableError` (Task 2).
- Produces: `BlnkLedgerAdapter implements LedgerPort` sous `LEDGER`. En-tête `X-Blnk-Key`, timeout 5 s (`undici`). `transfer` envoie `precise_amount`, `precision: 1`, `currency: 'XOF'`, `skip_queue: true`, `allow_overdraft`, `reference`, `source`, `destination`, `meta_data`. Mapping : 2xx → `APPLIED` ; `400` + `TXN_INSUFFICIENT_FUNDS` → `INSUFFICIENT_FUNDS` ; réponse doublon relevée au Task 1 → `DUPLICATE` ; timeout / 5xx / réseau → `LedgerUnavailableError`. Chaque appel logue `ledger.transfer` avec `reference`, `outcome`, `duration_ms`.

- [ ] **Step 1 : Tests** — `ensureLedger` idempotent (même id au 2e appel) ; transfert appliqué puis `getBalance` ; insuffisance → `INSUFFICIENT_FUNDS` ; même référence → `DUPLICATE`, solde inchangé ; `getBalanceAt(t0)` = solde avant le transfert ; URL injoignable → `LedgerUnavailableError`.
- [ ] **Step 2 : Lancer** — `npm run test:int -- blnk-ledger` → FAIL.
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer** → PASS.
- [ ] **Step 5 : Commit** — `feat: adaptateur ledger Blnk (transferts synchrones, doublons, soldes historiques)`

### Task 6 : Clés de dev, realm Keycloak et simulateur de participants

**Files:**
- Create: `tools/keygen/keygen.ts`, `infra/keycloak/realm-switch.json`, `tools/participant-sim/{main.ts,signing.ts,webhook-inbox.ts}`, `src/shared/infrastructure/crypto/switch-keys.ts`, `Dockerfile` ; services Compose `keygen`, `keycloak`, `participant-sim`
- Test: `test/integration/keycloak-token.int-spec.ts`, `tools/participant-sim/signing.spec.ts`

**Interfaces:**
- Produces:
  - `keygen` : si absentes, paires ES256 (JWK avec `kid`) pour `switch`, `alpha-pay`, `beta-mobile`, `gamma-bank`, `delta-wallet` → `/keys/<name>.private.jwk.json` et `.public.jwk.json`, copiées dans `./.dev-keys/`.
  - `signing.ts` (partagé par le sim, les tests et le bench) :
    - `canonicalString(method, path, timestamp, idempotencyKey, rawBody): string` = `` `${METHOD}\n${path}\n${timestamp}\n${idempotencyKey}\n${base64url(sha256(rawBody))}` `` (`idempotencyKey` = `''` si absent).
    - `signDetached(canonical: string, privateJwk: JWK): string` → JWS compact à charge détachée (`header..signature`, `alg: ES256`, `kid`), via `crypto.sign` synchrone (`dsaEncoding: 'ieee-p1363'`).
    - `verifyDetached(jws: string, canonical: string, publicJwks: JWK[]): boolean`.
    - `clientAssertion(clientId, audience, privateJwk): string` (JWT `iss = sub = clientId`, `aud`, `jti`, `exp` +60 s).
    - `fetchParticipantToken(code, opts: { tokenUrl; issuer; keysDir }): Promise<string>` (client credentials + `client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer`, cache jusqu'à 30 s avant expiration).
    - `signedHeaders(code, method, path, body: string, idempotencyKey?): Promise<Record<string, string>>` → `authorization`, `x-signature`, `x-timestamp`, `idempotency-key`, `content-type`.
  - Realm `switch` : `accessTokenLifespan: 300`, `ssoSessionIdleTimeout: 1800`, `ssoSessionMaxLifespan: 1800`.
    - Client `switch-api` : rôles client `payments:send`, `payments:cancel`, `payments:read` ; confidentiel, `clientAuthenticatorType: client-jwt`, `jwks.url=http://switch-api:3000/.well-known/jwks.json` (utilisé pour l'introspection).
    - Clients `alpha-pay`, `beta-mobile`, `gamma-bank`, `delta-wallet` : `serviceAccountsEnabled`, `client-jwt`, `use.jwks.url=true`, `jwks.url=http://participant-sim:4000/participants/<code>/jwks`, mapper d'audience `switch-api`, comptes de service avec les trois rôles.
    - Client public `backoffice` (code + PKCE S256, redirection Bruno). Client `backoffice-e2e` (direct access grants, **dev uniquement**, signalé dans le README).
    - Rôles realm `ops-viewer`, `ops-settlement`, `ops-risk`, `ops-auditor`, `ops-admin` ; utilisateurs `op-viewer`, `op-settlement`, `op-risk`, `op-auditor`, `op-admin`, un rôle chacun, mot de passe de dev `dev-only-password` (tenu par Keycloak).
  - `participant-sim` (Express, port 4000) : `GET /participants/:code/jwks` ; `POST /participants/:code/prepare` `{ method, path, body }` → `{ headers, rawBody }` (aide de démo pour Bruno) ; `POST /webhooks/:code` (vérifie `X-Switch-Signature` avec le JWKS du switch, déduplique sur `X-Event-Id`, logue `webhook.received` avec `payment_ref` du corps et le `traceparent`) ; `GET /inbox/:code` → `{ eventIds: string[], count: number }` ; `DELETE /inbox`.
  - `switch-keys.ts` : `loadSwitchKey(path): { privateJwk; publicJwk; kid }`.

- [ ] **Step 1 : Tests** — `signing.spec.ts` : signer puis vérifier → vrai ; un octet de corps modifié → faux. `keycloak-token.int-spec.ts` : `fetchParticipantToken('alpha-pay')` → `iss === 'http://localhost:8080/realms/switch'`, `azp === 'alpha-pay'`, `aud` contient `switch-api`, `resource_access['switch-api'].roles` contient les trois rôles, `exp - iat === 300`.
- [ ] **Step 2 : Lancer** — `docker compose up -d --wait keygen keycloak participant-sim && npm run test:int -- keycloak-token` → FAIL.
- [ ] **Step 3 : Implémenter** keygen, realm, sim, `Dockerfile` multi-étapes (une image, commande par service).
- [ ] **Step 4 : Lancer** → PASS.
- [ ] **Step 5 : Commit** — `feat: clés de dev, realm Keycloak et simulateur de participants`

### Task 7 : Participants

**Files:**
- Create: `src/features/participants/domain/participant.ts`, `application/{participant-directory.port.ts,get-participant.use-case.ts}`, `infrastructure/{participant.orm-entity.ts,typeorm-participant.directory.ts,participants.module.ts,seed.ts}`, `index.ts`
- Test: `src/features/participants/domain/participant.spec.ts`

**Interfaces:**
- Produces:
  - `class Participant { id; code; name; type: 'FINTECH'|'MMO'|'BANK'; keycloakClientId; status: 'ACTIVE'|'SUSPENDED'; webhookUrl; jwksUrl; exposureLimit: bigint; onboardingGated: boolean; canSend(): boolean; suspend(): void; changeLimit(limit: bigint): void }`.
  - `interface ParticipantDirectory { findByClientId(clientId): Promise<Participant|null>; findByCode(code): Promise<Participant|null>; findById(id): Promise<Participant|null>; listActive(): Promise<Participant[]>; save(p: Participant): Promise<void> }` ; `PARTICIPANT_DIRECTORY`.
  - `seedParticipants(directory)` idempotent : 4 participants des Global Constraints, `webhookUrl = http://participant-sim:4000/webhooks/<code>`, `jwksUrl = http://participant-sim:4000/participants/<code>/jwks`, ligne `participant_event_seq` à 0.

- [ ] **Step 1 : Tests** — `canSend()` faux si `SUSPENDED` ; `changeLimit(0n)` → `VALIDATION_FAILED` ; `suspend()` deux fois sans erreur.
- [ ] **Step 2 : Lancer** — `npm test` → FAIL.
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer** — `npm test` → PASS.
- [ ] **Step 5 : Commit** — `feat: participants (registre, statut, limite configurée)`

### Task 8 : Cycles (1/2) — domaine, verrou de cycle, provisionnement

**Files:**
- Create: `src/features/cycles/domain/{cycle.ts,netting.ts}`, `application/{cycle-repository.port.ts,cycle-gate.port.ts,provision-cycle.use-case.ts,ensure-open-cycle.use-case.ts}`, `infrastructure/{cycle.orm-entity.ts,cycle-balance.orm-entity.ts,typeorm-cycle.repository.ts,postgres-cycle-gate.ts,cycles.module.ts}`, `index.ts`
- Test: `src/features/cycles/domain/{cycle.spec.ts,netting.spec.ts}`, `src/features/cycles/application/provision-cycle.use-case.spec.ts`, `test/integration/cycle-gate.int-spec.ts`

**Interfaces:**
- Consumes: `LedgerPort`, `ParticipantDirectory`, `TransactionRunner`, `Clock`.
- Produces:
  - `type CycleStatus = 'PENDING'|'OPEN'|'CLOSING'|'CLOSED'|'SETTLED'` ; `type ClosingStep = 'SWITCHED'|'ORPHANS_RESOLVED'|'LIMITS_RELEASED'|'RECONCILED'|'FILE_EMITTED'`.
  - `class Cycle { id; seq: number; status: CycleStatus; openedAt?; closedAt?; settledAt?; closingStep?: ClosingStep; open(at); startClosing(at); markStep(step); close(at); settle(at) }` ; transition invalide → `INVALID_TRANSITION`.
  - `computeNetPositions(payments: { senderId: string; receiverId: string; amount: bigint }[]): Map<string, bigint>` ; `assertZeroSum(positions: Map<string, bigint>): void` (lève `DomainError('INVALID_TRANSITION', 'zero-sum violated')`).
  - `interface CycleGate { withCycle<T>(cycleId: string | 'OPEN', allowed: CycleStatus[], fn: (cycle: Cycle) => Promise<T>): Promise<T>; withExclusiveCycle<T>(cycleId: string, fn: (cycle: Cycle) => Promise<T>): Promise<T> }` — transaction via `TransactionRunner`, `SELECT … FOR SHARE` (resp. `FOR UPDATE`) sur la ligne du cycle ; statut hors `allowed` → `CYCLE_CLOSED`. `CYCLE_GATE`.
  - `interface CycleRepository { findOpen(): Promise<Cycle|null>; findClosing(): Promise<Cycle|null>; findById(id); nextSeq(): Promise<number>; save(c); balancesOf(cycleId): Promise<CycleBalance[]>; balanceOf(cycleId, participantId): Promise<CycleBalance>; saveBalance(b) }` ; `CycleBalance { cycleId; participantId; participantCode; blnkBalanceId; grantedLimit: bigint; limitAdjustments: number }` ; `CYCLE_REPOSITORY`.
  - `ProvisionCycleUseCase.execute(): Promise<Cycle>` — réutilise un cycle `PENDING` existant sinon en crée un (seq suivant) ; pour chaque participant actif sans `cycle_balances` : solde Blnk (`meta_data { participant, cycle }`), écriture `limit:{seq}:{code}` depuis `@limits` (`allowOverdraft: true`, `DUPLICATE` toléré), ligne `cycle_balances`.
  - `EnsureOpenCycleUseCase.execute(): Promise<Cycle>` — au démarrage de `switch-api` : aucun `OPEN` ni `CLOSING` → provisionne puis ouvre.

- [ ] **Step 1 : Tests** — `cycle.spec.ts` : `PENDING→OPEN→CLOSING→CLOSED→SETTLED` OK ; `OPEN→SETTLED` → `INVALID_TRANSITION`. `netting.spec.ts` : A→B 100, B→C 40, C→A 10 → A −90, B +60, C +30, somme 0. `provision-cycle.use-case.spec.ts` (fakes) : 3 participants → 3 soldes, 3 écritures `limit:1:<code>` de 1 000 000 ; relancé → aucune nouvelle écriture. `cycle-gate.int-spec.ts` : pendant un `withCycle('OPEN', ['OPEN'])` en attente, `withExclusiveCycle` attend, puis passe après relâchement ; `withCycle` sur un cycle `CLOSING` avec `allowed=['OPEN']` → `CYCLE_CLOSED`.
- [ ] **Step 2 : Lancer** — `npm test && npm run test:int -- cycle-gate` → FAIL.
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer** → PASS.
- [ ] **Step 5 : Commit** — `feat: cycles — machine à états, compensation, verrou de cycle et provisionnement Blnk`

### Task 9 : Authentification et autorisation

**Files:**
- Create: `src/features/auth/application/{principal.ts,authorize.ts,audit-recorder.port.ts}`, `infrastructure/{jwt-verifier.ts,introspection.client.ts,signature-verifier.ts,auth.guard.ts,decorators.ts,auth.module.ts}`, `index.ts`
- Test: `src/features/auth/infrastructure/{jwt-verifier.spec.ts,signature-verifier.spec.ts,auth.guard.spec.ts}`, `src/features/auth/application/authorize.spec.ts`

**Interfaces:**
- Consumes: `ParticipantDirectory`, `signing.ts` (`verifyDetached`, `canonicalString`).
- Produces:
  - `type ParticipantRole = 'payments:send'|'payments:cancel'|'payments:read'` ; `type OperatorRole = 'ops-viewer'|'ops-settlement'|'ops-risk'|'ops-auditor'|'ops-admin'` ;
    `type Principal = { kind: 'participant'; participantId; participantCode; clientId; roles: ParticipantRole[] } | { kind: 'operator'; userId; username; roles: OperatorRole[] }`.
  - `interface AuditRecorder { record(e: { actorType: 'participant'|'operator'; actorId: string; action: string; resource?: string; outcome: 'ALLOWED'|'DENIED'; reason?: string }): Promise<void> }` ; `AUDIT_RECORDER` (implémenté au Task 10).
  - `JwtVerifier.verify(token): Promise<JWTPayload>` — `createRemoteJWKSet` (URL interne Keycloak), vérifie `iss = keycloakIssuer`, `aud` contient `switch-api`, `exp`.
  - `IntrospectionClient.isActive(token): Promise<boolean>` — POST `/realms/switch/protocol/openid-connect/token/introspect` authentifié par `private_key_jwt` (clé du switch, `client_id=switch-api`), cache 5 s par empreinte de jeton ; erreur réseau / 5xx → `DomainError('AUTH_UNAVAILABLE')`.
  - `SignatureVerifier.verify(req: { method; path; headers; rawBody: Buffer }, jwksUrl: string): Promise<void>` — `X-Timestamp` (secondes epoch) hors ±60 s → `REQUEST_EXPIRED` ; signature absente / invalide / `kid` inconnu → `INVALID_SIGNATURE`. JWKS participant en cache 5 min.
  - Décorateurs : `@ParticipantAuth(...roles)`, `@OperatorAuth(...roles)`, `@SignedRequest()`, `@CurrentPrincipal()`, `@AuditAction('cycles.close')`. `AuthGuard` : JWT → introspection (`active:false` → `UNAUTHENTICATED`) → principal (participant via `findByClientId(azp)` ; `canSend()` exigé pour `payments:send` et `payments:cancel` sinon `FORBIDDEN`) ou opérateur (`realm_access.roles`, `sub`, `preferred_username`) → rôles requis → signature si `@SignedRequest`. Refus de rôle → `FORBIDDEN` + `record({ outcome: 'DENIED', action: <@AuditAction ou route> })` + log `authz.denied` ; pose `setLogField('participant', code)`.
  - `assertCanView(principal, p: { senderId; receiverId })` (émetteur ou récepteur) et `assertCanCancel(principal, p)` (émetteur) dans `authorize.ts` → `FORBIDDEN`.

- [ ] **Step 1 : Tests** — `jwt-verifier.spec.ts` (JWKS local) : mauvais `aud` → rejet ; expiré → rejet ; valide → payload. `signature-verifier.spec.ts` : valide → OK ; corps modifié d'un octet → `INVALID_SIGNATURE` ; horodatage à −61 s → `REQUEST_EXPIRED` ; signé avec la clé d'un autre participant → `INVALID_SIGNATURE`. `auth.guard.spec.ts` : introspection `active:false` → `UNAUTHENTICATED` ; `fails closed when introspection is unreachable` → `AUTH_UNAVAILABLE` ; opérateur `ops-viewer` sur `@OperatorAuth('ops-settlement')` → `FORBIDDEN` et `record` appelé avec `outcome: 'DENIED'` ; participant suspendu sur `payments:send` → `FORBIDDEN`. `authorize.spec.ts` : récepteur → `assertCanView` OK, `assertCanCancel` → `FORBIDDEN` ; tiers → `FORBIDDEN` sur les deux.
- [ ] **Step 2 : Lancer** — `npm test` → FAIL.
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer** — `npm test` → PASS.
- [ ] **Step 5 : Commit** — `feat: authentification Keycloak, introspection, signature des requêtes et autorisation fine`

### Task 10 : Audit, JWKS du switch et bootstrap de l'API

**Files:**
- Create: `src/features/audit/application/list-audit.use-case.ts`, `infrastructure/{audit.orm-entity.ts,typeorm-audit.recorder.ts,audit.controller.ts,audit.module.ts}`, `index.ts` ; `src/apps/{app.module.ts,api.main.ts}`, `src/shared/infrastructure/http/{jwks.controller.ts,health.controller.ts}` ; `src/features/cycles/infrastructure/admin-cycles.controller.ts` (route de clôture provisoire) ; service Compose `switch-api`
- Test: `src/features/audit/infrastructure/typeorm-audit.recorder.spec.ts`, `test/e2e/08-operator-role.e2e-spec.ts`, `test/support/{stack.ts,db.ts,operator-client.ts}`

**Interfaces:**
- Consumes: `AuditRecorder` (Task 9), `AuthGuard`.
- Produces:
  - `TypeOrmAuditRecorder implements AuditRecorder` — ajoute `trace_id` depuis `currentContext()` ; écrit **hors** de la transaction courante (connexion dédiée) pour qu'un refus soit tracé même si la requête échoue.
  - `GET /v1/admin/audit?outcome=&actorId=&limit=` (`ops-auditor`).
  - `GET /.well-known/jwks.json`, `GET /health/live`, `GET /health/ready` (Postgres + Blnk).
  - `AppModule.forRoot({ role: 'api'|'notifier'|'cycles' })` choisit les modules chargés. `api.main.ts` : `rawBody: true`, `ProblemFilter`, migrations, `seedParticipants()`, `EnsureOpenCycleUseCase`, écoute 3000.
  - Route provisoire `POST /v1/admin/cycles/close` (`@OperatorAuth('ops-settlement') @AuditAction('cycles.close')`) → `501` (remplacée au Task 14).
  - Support e2e : `OperatorClient.as(username): Promise<OperatorClient>` (jeton via `backoffice-e2e`) avec `get(path)`, `post(path, body?)`, `put(path, body)` → `{ status, body }`. `stack.ts` : `compose(args: string[])`, `waitForHealthy(service)`, `waitUntil(predicate, timeoutMs, intervalMs = 250)`, `containerStartedAt(service)`. `db.ts` : `query(sql, params)` sur la base `switch`.

- [ ] **Step 1 : Tests** — unitaire : `record` renseigne `trace_id`. E2E `08-operator-role` : `op-viewer` → `POST /v1/admin/cycles/close` → 403 `FORBIDDEN` ; une ligne `audit_log` `DENIED` avec `actor_id` = `sub` de `op-viewer` et `action = 'cycles.close'` ; `op-auditor` la retrouve via `GET /v1/admin/audit?outcome=DENIED` ; `op-viewer` sur `GET /v1/admin/audit` → 403.
- [ ] **Step 2 : Lancer** — `docker compose up -d --build --wait && npm run test:e2e -- 08` → FAIL.
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer** → PASS.
- [ ] **Step 5 : Commit** — `feat: journal d'audit, JWKS du switch, santé et bootstrap de l'API`

### Task 11 : Notifications — outbox, notifier, flux d'événements

**Files:**
- Create: `src/features/notifications/domain/{outbox-event.ts,retry-policy.ts}`, `application/{outbox.port.ts,deliver-due-events.use-case.ts,list-events.use-case.ts,webhook-sender.port.ts,outbox-store.port.ts}`, `infrastructure/{outbox.orm-entity.ts,typeorm-outbox.ts,http-webhook-sender.ts,events.controller.ts,admin-outbox.controller.ts,notifier.worker.ts,notifications.module.ts}`, `index.ts` ; `src/apps/notifier.main.ts` ; service Compose `switch-notifier`
- Test: `src/features/notifications/domain/retry-policy.spec.ts`, `src/features/notifications/application/deliver-due-events.use-case.spec.ts`, `test/integration/outbox.int-spec.ts`

**Interfaces:**
- Produces:
  - `type EventType = 'payment.accepted'|'payment.rejected'|'payment.failed'|'payment.cancelled'|'cycle.closed'|'settlement.position'|'cycle.settled'`.
  - `interface Outbox { enqueue(events: { participantId: string; type: EventType; payload: Record<string, unknown>; paymentRef?: string }[]): Promise<void> }` — dans la transaction courante ; `seq` via `UPDATE participant_event_seq SET last_seq = last_seq + 1 WHERE participant_id = $1 RETURNING last_seq` (verrou de ligne jusqu'au commit : ordre de commit = ordre de `seq`) ; enregistre `trace_context` = `currentContext().traceparent`. `OUTBOX`.
  - `nextAttemptDelay(attempts: number, firstCreatedAt: Date, now: Date): number | null` — `min(2^attempts × 1000, 3_600_000)` ms ; `null` (→ `DEAD`) si `now − firstCreatedAt` > 24 h.
  - `DeliverDueEventsUseCase.execute(batchSize = 100): Promise<{ delivered: number; failed: number; dead: number }>` — dans une transaction : `SELECT … WHERE status = 'PENDING' AND next_attempt_at <= now() ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT n`, envoi parallèle (max 10), mise à jour, commit. Chaque envoi s'exécute dans `runWithContext({ payment_ref, traceparent })`.
  - `WebhookSender.send(url, event): Promise<'OK'|'FAILED'>` — POST `{ id, seq, type, occurredAt, data }`, en-têtes `X-Event-Id`, `X-Event-Seq`, `X-Switch-Signature` (JWS détaché ES256, clé du switch, sur le corps brut), `traceparent` ; timeout 5 s ; non-2xx → `FAILED`.
  - `notifier.worker.ts` : boucle chaînée toutes les 200 ms, arrêt propre sur SIGTERM.
  - `GET /v1/events?after={seq}&limit=100` (`payments:read`) → événements du participant appelant, `seq > after`, triés par `seq`.
  - `POST /v1/admin/outbox/:id/replay` (`ops-admin`) → `DEAD` → `PENDING`, `attempts = 0`, audit `ALLOWED`.

- [ ] **Step 1 : Tests** — `retry-policy.spec.ts` : attempts 0 → 1000, 3 → 8000, 12 → 3 600 000 ; créé il y a 25 h → `null`. Use case (fakes) : succès → `DELIVERED` ; échec → `attempts + 1`, `next_attempt_at` décalé ; échec au-delà de 24 h → `DEAD`. `outbox.int-spec.ts` : deux transactions concurrentes pour le même participant → `seq` consécutifs, sans trou, dans l'ordre de commit ; un événement verrouillé par un worker n'est pas pris par un second ; rollback de la transaction métier → aucun événement.
- [ ] **Step 2 : Lancer** — `npm test && npm run test:int -- outbox` → FAIL.
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer** → PASS.
- [ ] **Step 5 : Commit** — `feat: outbox transactionnelle, notifier avec relances et flux d'événements`

### Task 12 : Paiements — accepter, consulter, annuler

**Files:**
- Create: `src/features/payments/domain/payment.ts`, `application/{payment-repository.port.ts,initiate-payment.use-case.ts,resolve-pending-payment.use-case.ts,cancel-payment.use-case.ts,get-payment.use-case.ts,list-payments.use-case.ts}`, `infrastructure/{payment.orm-entity.ts,typeorm-payment.repository.ts,payments.controller.ts,dto.ts,admin-payments.controller.ts,payments.module.ts}`, `index.ts` ; `test/support/participant-client.ts`
- Test: `src/features/payments/domain/payment.spec.ts`, `src/features/payments/application/{initiate-payment.use-case.spec.ts,cancel-payment.use-case.spec.ts}`, `src/features/payments/infrastructure/payments.controller.spec.ts`, `test/e2e/02-replay.e2e-spec.ts`, `test/e2e/07-cross-participant.e2e-spec.ts`

**Interfaces:**
- Consumes: `LedgerPort`, `CycleGate`, `CycleRepository.balanceOf` (via `cycles/index.ts`), `ParticipantDirectory`, `Outbox`, `FeatureFlags`, `TransactionRunner`, `Clock`, `assertCanView`, `assertCanCancel`, `AuditRecorder`.
- Produces:
  - `type PaymentStatus` (Global Constraints) ; `class Payment` — `id, reference, senderId, receiverId, amount: bigint, currency, type: 'TRANSFER'|'MERCHANT', status, cycleId, idempotencyKey, requestHash, ledgerTxnId?, cancelLedgerTxnId?, rejectionReason?, payer?, payee?, createdAt, updatedAt` ; `static receive(props)`, `accept(ledgerTxnId: string | undefined, at)`, `reject(reason, at)`, `fail(reason, at)`, `cancel(cancelTxnId: string | undefined, at)`, `clear(at)`, `settle(at)` ; `pullTransitions(): { from; to; at }[]`.
  - `interface PaymentRepository { insertReceived(p): Promise<'INSERTED'|'CONFLICT'>; findByIdempotency(senderId, key): Promise<Payment|null>; findById(id, lock?: 'update'|'share'): Promise<Payment|null>; save(p): Promise<void>; list(f: { participantId; cycleId?; status?; limit }): Promise<Payment[]>; findStaleReceived(olderThan: Date, cycleId?: string): Promise<Payment[]>; listByCycle(cycleId, statuses: PaymentStatus[]): Promise<Payment[]>; markCycle(cycleId, from: PaymentStatus[], to: 'CLEARED'|'SETTLED'): Promise<number> }` ; `save` écrit aussi `payment_status_history`.
  - `InitiatePaymentUseCase.execute(cmd: { principal; receiverCode; amount: bigint; type; externalRef?; payer?; payee?; idempotencyKey; requestHash }): Promise<{ httpStatus: 201|202|422; payment: Payment }>` :
    1. idempotence : existant avec la même clé → hash identique ? attendre un état non-`RECEIVED` (`findById(id, 'share')`, puis sondage 50 ms jusqu'à 5 s) et renvoyer le même résultat ; hash différent → `IDEMPOTENCY_CONFLICT` ;
    2. règles : émetteur ≠ récepteur (`INVALID_RECEIVER`) ; récepteur inconnu ou suspendu → enregistré `REJECTED` motif `RECEIVER_UNAVAILABLE`, 422 ; `MERCHANT` exige `payment-type.merchant` pour l'émetteur ; émetteur `onboardingGated` exige `participant.onboarding` → sinon `FEATURE_DISABLED` ;
    3. **Tx1** `CycleGate.withCycle('OPEN', ['OPEN'])` : `insertReceived` avec le `cycleId` ouvert (`CONFLICT` → étape 1) ; `setLogField('payment_ref', reference)` ;
    4. **Tx2** `ResolvePendingPaymentUseCase.execute(id, ['OPEN'])` ; statut final `ACCEPTED` → 201, `REJECTED` → 422, `RECEIVED` → 202.
  - `ResolvePendingPaymentUseCase.execute(paymentId: string, allowedCycleStatuses: CycleStatus[]): Promise<Payment>` — `CycleGate.withCycle(payment.cycleId, allowed)` ; `findById(id, 'update')` ; pas `RECEIVED` → renvoyer tel quel ; sinon `ledger.transfer({ reference: 'pay:' + id, source: soldeCycle(émetteur), destination: soldeCycle(récepteur), allowOverdraft: false, metadata: { paymentId, reference, cycle } })` : `APPLIED`/`DUPLICATE` → `accept` + `payment.accepted` à l'émetteur et au récepteur ; `INSUFFICIENT_FUNDS` → `reject('EXPOSURE_LIMIT_EXCEEDED')` + `payment.rejected` à l'émetteur ; `LedgerUnavailableError` ou `CYCLE_CLOSED` → laisser `RECEIVED` (rollback), log `payment.pending`. Exporté par `payments/index.ts` (utilisé aux Tasks 13 et 14).
  - `CancelPaymentUseCase.execute({ principal, paymentId })` — `assertCanCancel` ; `withCycle(payment.cycleId, ['OPEN'])` sinon `CYCLE_CLOSED` ; déjà `CANCELLED` → renvoyer tel quel ; `ACCEPTED` exigé (`INVALID_TRANSITION` sinon) ; transfert `cancel:{id}` récepteur → émetteur, `allowOverdraft: true` ; si le solde de cycle du récepteur passe sous 0 (`getBalance`), log `limit.breached_by_cancellation` ; `payment.cancelled` aux deux parties.
  - `GetPaymentUseCase` (`assertCanView`, refus audité `DENIED`), `ListPaymentsUseCase` (paiements où l'appelant est émetteur ou récepteur).
  - HTTP : `POST /v1/payments` (`@ParticipantAuth('payments:send') @SignedRequest()`, `Idempotency-Key` obligatoire (`VALIDATION_FAILED` sinon), `requestHash = sha256(rawBody)`), `GET /v1/payments/:id`, `GET /v1/payments?cycle=&status=` (`payments:read`), `POST /v1/payments/:id/cancel` (`payments:cancel`, signé), `GET /v1/admin/payments?reference=` (`ops-viewer`). DTO `zod` : `{ receiver: string; amount: number (entier); currency: 'XOF'; type: 'TRANSFER'|'MERCHANT'; externalRef?: string (≤ 64); payer?: { name?; phone?; account? }; payee?: idem }` ; `amount` passé à `parseAmount`. Réponse : paiement sérialisé (montants en chaînes, `payer`/`payee` masqués par `maskPii`).
  - `ParticipantClient.for(code)` (tests) : `sendPayment(body, { idempotencyKey?, timestampOverride? })`, `getPayment(id)`, `listPayments()`, `cancel(id)`, `events(after)` → `{ status, body }`.

- [ ] **Step 1 : Tests domaine** — `REJECTED→ACCEPTED` et `CANCELLED→CLEARED` → `INVALID_TRANSITION` ; `ACCEPTED→CANCELLED` OK ; `pullTransitions` renvoie l'historique.
- [ ] **Step 2 : Tests use case (fakes en mémoire)** — accepté → 201 + 2 événements ; insuffisant → 422 `EXPOSURE_LIMIT_EXCEEDED` + 1 événement ; `returns 202 and leaves RECEIVED when ledger is unavailable` ; même clé + même hash → même résultat, `ledger.transfer` appelé une seule fois ; même clé + hash différent → `IDEMPOTENCY_CONFLICT` ; émetteur = récepteur → `INVALID_RECEIVER` ; `MERCHANT` avec flag désactivé → `FEATURE_DISABLED` ; `delta-wallet` avec flag désactivé → `FEATURE_DISABLED` ; annulation dans un cycle `CLOSING` → `CYCLE_CLOSED` ; double annulation → un seul transfert `cancel:`.
- [ ] **Step 3 : Test contrôleur** — `rejects malformed amounts` : `"1000"`, `10.5`, `0`, `-1`, `5000001`, `9007199254740993` → 400 `VALIDATION_FAILED`, use case non appelé ; sans `Idempotency-Key` → 400.
- [ ] **Step 4 : E2E** — `02-replay` : même requête signée envoyée 2 fois puis 50 fois en parallèle → un seul paiement en base, solde de cycle Blnk de l'émetteur diminué une seule fois, statuts HTTP et `body.id` identiques ; même clé + corps différent → 409 ; requête avec `timestampOverride = now − 61 s` → 401 `REQUEST_EXPIRED`. `07-cross-participant` : paiement alpha→beta ; `gamma-bank` → `GET` et `cancel` → 403 et deux lignes `audit_log` `DENIED` ; `beta-mobile` → `GET` OK, `cancel` → 403.
- [ ] **Step 5 : Lancer** — `npm test && docker compose up -d --build --wait && npm run test:e2e -- 02 07` → FAIL, implémenter, puis PASS.
- [ ] **Step 6 : Commit** — `feat: paiements — acceptation temps réel, idempotence, annulation, consultation`

### Task 13 : Processus cycles et récupération des orphelins

**Files:**
- Create: `src/features/payments/infrastructure/recovery.job.ts`, `src/apps/cycles.main.ts` ; service Compose `switch-cycles`
- Test: `src/features/payments/application/resolve-pending-payment.use-case.spec.ts`

**Interfaces:**
- Consumes: `ResolvePendingPaymentUseCase`, `PaymentRepository.findStaleReceived`.
- Produces: `RecoveryJob` (`@Interval(5000)`) : paiements `RECEIVED` de plus de 10 s → `resolve(id, ['OPEN'])` un par un ; une erreur est loguée sans arrêter la boucle. `cycles.main.ts` : `AppModule.forRoot({ role: 'cycles' })`, santé sur 3002, pas d'API publique.

- [ ] **Step 1 : Tests** — `re-post with same reference resolves to ACCEPTED on DUPLICATE` ; `INSUFFICIENT_FUNDS` au re-post → `REJECTED` ; cycle `CLOSING` avec `allowed=['OPEN']` → reste `RECEIVED` ; paiement déjà `ACCEPTED` → aucun appel au ledger.
- [ ] **Step 2 : Lancer** — `npm test` → FAIL.
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer** → PASS.
- [ ] **Step 5 : Commit** — `feat: processus cycles et récupération des paiements orphelins`

### Task 14 : Cycles (2/2) — clôture, fichier de règlement, règlement

**Files:**
- Create: `src/features/cycles/application/{payments-of-cycle.port.ts,close-cycle.use-case.ts,settle-cycle.use-case.ts,settlement-file.ts,get-settlement-file.use-case.ts}`, `src/features/cycles/infrastructure/{settlement-file.orm-entity.ts,close-scheduler.ts}`, `src/features/payments/infrastructure/payments-of-cycle.adapter.ts` (exporté par `payments/index.ts`) ; modifier `src/features/cycles/infrastructure/admin-cycles.controller.ts`
- Test: `src/features/cycles/application/{close-cycle.use-case.spec.ts,settle-cycle.use-case.spec.ts,settlement-file.spec.ts}`, `test/e2e/04-close-under-load.e2e-spec.ts`, `test/e2e/05-blnk-matches-file.e2e-spec.ts`

**Interfaces:**
- Consumes: `CycleGate`, `CycleRepository`, `ProvisionCycleUseCase`, `LedgerPort`, `Outbox`, `FeatureFlags`, `AuditRecorder`, `ResolvePendingPaymentUseCase` (par l'adaptateur).
- Produces:
  - `interface PaymentsOfCycle { resolvePending(cycleId: string): Promise<number /* restants */>; netPositions(cycleId: string): Promise<Map<string, bigint>>; markCleared(cycleId: string): Promise<void>; markSettled(cycleId: string): Promise<void> }` ; `PAYMENTS_OF_CYCLE`. L'adaptateur appelle `resolve(id, ['OPEN','CLOSING'])` pour chaque `RECEIVED` du cycle ; `netPositions` agrège `ACCEPTED|CLEARED|SETTLED` avec `computeNetPositions` (participants sans paiement → 0).
  - `CloseCycleUseCase.execute({ trigger: 'SCHEDULE'|'OPERATOR'; actorId? }): Promise<Cycle>` — un cycle `CLOSING` existe → `resumeIfClosing()` si `trigger = 'SCHEDULE'`, sinon `CYCLE_CLOSED` (409). Étapes (`closing_step` persisté après chacune) :
    1. `ProvisionCycleUseCase` (N+1 `PENDING`) ;
    2. `withExclusiveCycle(N)` : N `startClosing`, N+1 `open`, step `SWITCHED` ;
    3. `resolvePending(N)` répété (pause 1 s) jusqu'à 0 restant, au plus 60 s, sinon arrêt avec log `cycle.orphans_unresolved` → `ORPHANS_RESOLVED` ;
    4. pour chaque solde : `limit-release:{seq}:{code}` du montant `grantedLimit` (solde → `@limits`, `allowOverdraft: true`, `DUPLICATE` toléré) → `LIMITS_RELEASED` ;
    5. `getBalance` de chaque solde, `assertZeroSum`, comparaison à `netPositions` ; écart → log `cycle.reconciliation_failed` (détail par participant), arrêt, cycle laissé `CLOSING` → sinon `RECONCILED` ;
    6. `buildSettlementFile` (+ `buildUsdcInstruction` pour les participants avec `settlement.usdc`), `settlement_files`, `close`, `markCleared`, événements `cycle.closed` et `settlement.position` (sa position) à chaque participant → `FILE_EMITTED`.
    `resumeIfClosing(): Promise<void>` reprend à l'étape suivant `closing_step` ; appelé au démarrage de `switch-cycles`.
  - `buildSettlementFile(cycle: { seq; closedAt: Date }, positions: { participantCode: string; net: bigint }[]): { json: string; csv: string; sha256: string }` — JSON `{ cycle, closedAt, currency: 'XOF', positions: [{ participant, net, direction: 'PAY'|'RECEIVE'|'NONE' }], totals: { pay, receive } }`, positions triées par code, montants en chaînes ; CSV `participant,net,direction`.
  - `buildUsdcInstruction(positions, rate: number): string` — JSON `{ rate, instructions: [{ participant, usdc: string (6 décimales), direction }] }`, format `USDC_INSTRUCTION`, simulé.
  - `SettleCycleUseCase.execute(cycleId, actorId)` — `CLOSED` exigé (`INVALID_TRANSITION`) ; pour chaque participant, `settle:{seq}:{code}` : net > 0 → solde → `@settlement-{seq}` ; net < 0 → `@settlement-{seq}` → solde ; `allowOverdraft: true` ; puis chaque solde de cycle = 0 (sinon log `cycle.settlement_mismatch` et arrêt) ; `settle`, `markSettled`, `cycle.settled` à chaque participant.
  - HTTP : `POST /v1/admin/cycles/close` (`ops-settlement`, remplace le `501`), `POST /v1/admin/cycles/:id/settle` (`ops-settlement`), `GET /v1/admin/cycles`, `GET /v1/admin/cycles/:id`, `GET /v1/admin/cycles/:id/settlement-file?format=json|csv|usdc` (`ops-viewer`). Actions réussies → audit `ALLOWED`.
  - `CloseScheduler` (`switch-cycles`) : cron `CYCLE_CLOSE_CRON` → `execute({ trigger: 'SCHEDULE' })`.

- [ ] **Step 1 : Tests unitaires (fakes)** — clôture nominale : étapes dans l'ordre et références Blnk attendues ; `rejects a second close while one is CLOSING` ; reprise depuis `LIMITS_RELEASED` sans nouvelle écriture `limit-release` ; écart Blnk / base → reste `CLOSING`, aucun fichier ; règlement : soldes ramenés à 0, `@settlement-{seq}` à 0 ; `settlement-file.spec.ts` : −90 / +60 / +30 → JSON et CSV attendus, SHA-256 identique sur deux appels.
- [ ] **Step 2 : E2E `04-close-under-load`** — 3 participants envoient en continu (≈ 20/s au total) pendant 20 s ; clôture par `op-settlement` à t = 10 s ; ensuite : aucun `RECEIVED` après 15 s ; chaque paiement `ACCEPTED|CLEARED` a un seul `cycle_id` ; tous les paiements `CLEARED` sont dans le cycle clos, tous les `ACCEPTED` dans le nouveau ; positions du fichier = `netPositions` ; nombre de 201/202-acceptés côté clients = nombre `ACCEPTED|CLEARED` en base.
- [ ] **Step 3 : E2E `05-blnk-matches-file`** — après clôture : pour chaque participant, `net` du fichier = `getBalance(solde de cycle)` = `getBalanceAt(solde, closedAt + 1 s)` ; somme des `net` = 0 ; après `settle`, tous les soldes de cycle = 0 et `@settlement-{seq}` = 0.
- [ ] **Step 4 : Lancer** — `npm test && npm run test:e2e -- 04 05 08` → FAIL, implémenter, puis PASS (le test 08 doit rester vert).
- [ ] **Step 5 : Commit** — `feat: clôture de cycle reprenable, fichier de règlement et écritures de règlement`

### Task 15 : Feature flags Unleash

**Files:**
- Create: `src/shared/infrastructure/flags/{unleash-flags.adapter.ts,flags.module.ts}`, `tools/flags-init/init-flags.ts` ; services Compose `unleash`, `flags-init`
- Test: `src/shared/infrastructure/flags/unleash-flags.adapter.spec.ts`, `test/e2e/10-feature-flag-live.e2e-spec.ts`

**Interfaces:**
- Consumes: `FeatureFlags`, `FlagName` (Task 2).
- Produces:
  - `UnleashFlagsAdapter implements FeatureFlags` — `unleash-client`, `refreshInterval: 5000`, `environment = appEnv`, contexte `{ userId: participantCode, properties: { participantId: participantCode } }`, `bootstrap: { data: [] }` → tout faux si Unleash injoignable, sans bloquer le démarrage.
  - Unleash 6 (base `unleash`) avec `INIT_ADMIN_API_TOKENS` et `INIT_CLIENT_API_TOKENS` (jetons de dev dans `.env.example`) ; `flags-init` crée de façon idempotente via l'API admin, en `development`, une stratégie `flexibleRollout` 100 % avec contrainte `participantId IN [...]` : `payment-type.merchant` → `alpha-pay, beta-mobile` ; `participant.onboarding` → `delta-wallet` ; `settlement.usdc` → `gamma-bank`. En `production` : flags désactivés.

- [ ] **Step 1 : Tests** — `returns false for every flag when Unleash is unreachable` (URL invalide, aucune exception). E2E `10-feature-flag-live` : `alpha-pay` envoie un `MERCHANT` → 201 ; désactivation du flag en `development` via l'API admin Unleash ; dans les 7 s, `MERCHANT` → 403 `FEATURE_DISABLED` et `TRANSFER` → 201 ; réactivation → 201 dans les 7 s ; `containerStartedAt('switch-api')` inchangé.
- [ ] **Step 2 : Lancer** — `npm test && npm run test:e2e -- 10` → FAIL.
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer** → PASS.
- [ ] **Step 5 : Commit** — `feat: feature flags Unleash par environnement et par participant`

### Task 16 : Positions et administration des participants

**Files:**
- Create: `src/features/cycles/application/{get-position.use-case.ts,adjust-limit.use-case.ts}`, `src/features/cycles/infrastructure/positions.controller.ts`, `src/features/participants/application/suspend-participant.use-case.ts`, `src/features/participants/infrastructure/admin-participants.controller.ts`
- Test: `src/features/cycles/application/adjust-limit.use-case.spec.ts`, `test/e2e/11-positions-and-limits.e2e-spec.ts`

**Interfaces:**
- Produces:
  - `GetPositionUseCase.execute(participantId)` → `{ cycle: number; limit: string; net: string; available: string }` avec `available = getBalance(solde)`, `net = available − grantedLimit` ; `GET /v1/positions/current` (`payments:read`).
  - `AdjustLimitUseCase.execute({ code, newLimit: bigint, actorId })` — `withCycle('OPEN', ['OPEN'])` ; `delta = newLimit − grantedLimit` ; `delta ≠ 0` → transfert `limit-adj:{seq}:{code}:{limitAdjustments + 1}` (`@limits` → solde si `delta > 0`, solde → `@limits` sinon, `allowOverdraft: true`) ; met à jour `granted_limit`, `limit_adjustments`, `participants.exposure_limit` ; audit `ALLOWED`. `PUT /v1/admin/participants/:code/limit` `{ limit: number }` (`ops-risk`).
  - `SuspendParticipantUseCase` — `POST /v1/admin/participants/:code/suspend` (`ops-risk`), audit `ALLOWED`.

- [ ] **Step 1 : Tests** — baisse 1 000 000 → 400 000 avec une position nette de −600 000 → écriture solde → `@limits` de 600 000, solde de cycle −200 000 ; hausse → écriture dans l'autre sens ; deux ajustements → références `…:1` puis `…:2`. E2E : après alpha→beta 300 000, `GET /v1/positions/current` d'alpha → `net = "-300000"`, `available = "700000"` ; limite d'alpha ramenée à 200 000 → paiement de 1 → 422 `EXPOSURE_LIMIT_EXCEEDED`.
- [ ] **Step 2 : Lancer** — `npm test && npm run test:e2e -- 11` → FAIL.
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer** → PASS.
- [ ] **Step 5 : Commit** — `feat: positions des participants, ajustement de limite et suspension`

### Task 17 : Preuves restantes — concurrence, arrêt brutal, révocation

**Files:**
- Test: `test/e2e/01-limit-concurrency.e2e-spec.ts`, `test/e2e/03-crash-no-event-loss.e2e-spec.ts`, `test/e2e/06-keycloak-disable.e2e-spec.ts`

**Interfaces:**
- Consumes: `ParticipantClient`, `OperatorClient`, `stack.ts`, `db.ts`, `GET /inbox/:code` et `DELETE /inbox` du sim.

- [ ] **Step 1 : `01-limit-concurrency`** — clôturer le cycle courant (positions remises à zéro dans le nouveau cycle) ; limite d'`alpha-pay` à 1 000 000 via `PUT …/limit` ; amener sa position nette à −990 000 (paiements vers `beta-mobile`) ; 200 paiements de 1 000 en parallèle (clés distinctes) ; attendre qu'aucun ne soit `RECEIVED` ; attendus : exactement 10 `ACCEPTED`, 190 `REJECTED`, solde de cycle Blnk d'`alpha-pay` = 0, position nette = −1 000 000.
- [ ] **Step 2 : `03-crash-no-event-loss`** — `DELETE /inbox` ; charge de 15 s ; à t = 5 s `compose(['kill', '-s', 'SIGKILL', 'switch-api'])` puis `up -d switch-api` ; à t = 8 s idem pour `switch-notifier` ; après la charge, attendre ≤ 60 s : aucun paiement `RECEIVED` ; pour chaque participant, les `id` d'`outbox_events` qui le concernent ⊆ `eventIds` de son inbox ; aucun `outbox_events.status = 'DEAD'`.
- [ ] **Step 3 : `06-keycloak-disable`** — paiement `gamma-bank` → 201 ; désactivation du client `gamma-bank` via l'API admin Keycloak (`PUT /admin/realms/switch/clients/{id}` avec `enabled: false`) ; dans les 6 s, même jeton → 401 ; obtention d'un nouveau jeton refusée par Keycloak ; `containerStartedAt('switch-api')` inchangé ; réactivation en `afterAll`. Si l'introspection reste `active: true` pour un client désactivé, appliquer le repli du design §9 et le documenter dans l'ADR-002.
- [ ] **Step 4 : Lancer** — `npm run test:e2e -- 01 03 06` → PASS ; en cas d'échec, corriger le code, pas les tests.
- [ ] **Step 5 : Commit** — `test: preuves concurrence, arrêt brutal et révocation Keycloak`

### Task 18 : Observabilité — Loki, Alloy, Grafana

**Files:**
- Create: `infra/loki/loki.yaml`, `infra/alloy/config.alloy`, `infra/grafana/provisioning/datasources/loki.yaml`, `infra/grafana/provisioning/dashboards/{dashboards.yaml,switch.json}` ; services Compose `loki`, `alloy`, `grafana`
- Test: `test/e2e/12-trace-payment-in-logs.e2e-spec.ts`

**Interfaces:**
- Produces: Loki `retention_period: 720h` (compactor `retention_enabled: true`) ; Alloy lit les logs Docker via `discovery.docker`, label `app="switch"` pour les services `switch-*` et `participant-sim`, label `service` = nom Compose ; Grafana (lecture anonyme, port 3001) avec le tableau de bord « Switch » : variable `payment_ref`, panneau logs `{app="switch"} | json | payment_ref="$payment_ref"`, panneau erreurs par service, panneau `authz.denied`.

- [ ] **Step 1 : Test** — après un paiement alpha→beta accepté et notifié, requête Loki `query_range` `{app="switch"} | json | payment_ref="<ref>"` (attente ≤ 20 s) → lignes d'au moins `switch-api`, `switch-notifier` et `participant-sim`, avec le même `trace_id` ; aucune ligne ne contient `Bearer ` ni le `payer.phone` envoyé.
- [ ] **Step 2 : Lancer** — `docker compose up -d --wait && npm run test:e2e -- 12` → FAIL.
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer** → PASS.
- [ ] **Step 5 : Commit** — `feat: logs centralisés Loki/Grafana et suivi d'un paiement de bout en bout`

### Task 19 : Mesures de performance

**Files:**
- Create: `tools/bench/run.ts`, cible `make bench`, `docs/performance.md`
- Test: `test/e2e/09-performance-smoke.e2e-spec.ts`

**Interfaces:**
- Consumes: `signing.ts` (`signedHeaders` en version synchrone avec jeton préchargé), `fetchParticipantToken`.
- Produces: `npm run bench -- --scenario steady|ramp [--duration 300] [--rate 20]` — `autocannon` avec `setupRequest` qui signe chaque requête (clé d'idempotence unique, horodatage courant), émetteurs et récepteurs tournant entre les 3 participants ; limites relevées à 10^12 via `PUT …/limit` avant le bench. Sortie `bench-results/<date>-<scenario>.json` + tableau console (débit, p50/p95/p99, erreurs par statut). `ramp` : paliers 20/50/100/200/400 req/s de 30 s, arrêt quand p99 > 500 ms ou erreurs > 1 %.

- [ ] **Step 1 : Test fumée** — `steady` à 20 req/s pendant 15 s : 0 erreur, p99 < 500 ms.
- [ ] **Step 2 : Lancer** — `npm run test:e2e -- 09` → PASS.
- [ ] **Step 3 : Mesurer** — `make bench` (steady 300 s + ramp) ; `docs/performance.md` : machine (Apple M1 Max, 64 Go, ressources allouées à Docker Desktop), versions, commande exacte, résultats, goulot observé (`docker stats` pendant le ramp).
- [ ] **Step 4 : Commit** — `perf: banc de charge reproductible et mesures`

### Task 20 : Documentation, contrat d'API et collection Bruno

**Files:**
- Create: `tools/openapi/export.ts`, `docs/openapi.yaml`, `bruno/**`, `docs/data-model.md`, `docs/status.md`, `docs/architecture.md`, `docs/sequence-payment.md`, `docs/adr/001-clean-architecture-frontieres.md`, `docs/adr/002-blnk-ligne-de-credit.md`, `README.md`
- Test: `test/arch/openapi-up-to-date.spec.ts`

- [ ] **Step 1 : OpenAPI** — décorateurs `@nestjs/swagger` sur tous les contrôleurs (schémas, en-têtes `Idempotency-Key`, `X-Signature`, `X-Timestamp`, schémas de sécurité OAuth2 client credentials et authorization code, réponses problem+json) ; `npm run openapi:export` écrit `docs/openapi.yaml` ; le test régénère en mémoire et compare au fichier commité.
- [ ] **Step 2 : Bruno** — environnement `local` ; pré-requête des routes participants via `participant-sim /participants/{code}/prepare` ; OAuth2 authorization code + PKCE sur `backoffice` pour les routes opérateur ; dossier « Démo jury » ordonné selon les 9 vérifications + désactivation de flag + recherche dans les logs.
- [ ] **Step 3 : Diagrammes Mermaid** — ER (toutes les tables du Task 4), statuts paiement et cycle (§15), architecture une page (conteneurs, flux, frontières), séquence d'un paiement avec cas d'échec (limite, rejeu, Blnk indisponible → 202 puis récupération, crash entre Blnk et commit).
- [ ] **Step 4 : ADR** — 001 : frontières par fonctionnalité, règles dependency-cruiser et démonstration de violation, entorses assumées (verrou de cycle derrière `CycleGate`, transaction Postgres tenue pendant l'appel Blnk, lectures Blnk directes pour les positions, `granted_limit` en base). 002 : ligne de crédit Blnk, `skip_queue`, position nette, annulation pouvant dépasser la limite, fonctions Blnk utilisées / non utilisées, clé du switch (`private_key_jwt`) et clé d'API Blnk comme secrets d'infrastructure.
- [ ] **Step 5 : `docs/architecture.md` (2 pages max)** — ce qui casse en premier à 40 participants / 500 paiements/s (verrou Blnk par solde chaud, transaction Postgres tenue pendant l'appel Blnk, sondage de l'outbox, introspection par requête), ce qu'on change (PgBouncer, réplicas API, tranches de limite par sous-solde, LISTEN/NOTIFY puis file de messages pour l'outbox, cache d'introspection partagé), règlement en USDC (adaptateur de rail, taux figé à la clôture, adresses par participant, confirmation on-chain → `SETTLED`, flag `settlement.usdc`), risques (agrément BCEAO et statut des stablecoins dans l'UEMOA, LBC/FT, résidence des données, maturité de Blnk 0.x, gestion des clés, point unique de défaillance).
- [ ] **Step 6 : README** — lancement (`docker compose up`, prérequis, ports, comptes de dev), parcours de démo, choix, limites, écarts assumés, ce qui a été **réellement** testé (sortie des suites), ce qui manque et comment le faire, « avec 2 semaines de plus », où vont les logs / combien de temps / comment les consulter, comment retrouver un paiement.
- [ ] **Step 7 : Vérification finale** — `docker compose down -v && docker compose up -d --build --wait && npm test && npm run test:int && npm run test:e2e` → tout PASS ; consigner les résultats dans le README.
- [ ] **Step 8 : Commit** — `docs: README, OpenAPI, diagrammes, ADR, architecture et collection Bruno`
