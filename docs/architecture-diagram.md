# Diagramme d'architecture

![Architecture du switch](architecture.svg)

<details>
<summary>Source Mermaid (même contenu, en texte)</summary>

```mermaid
flowchart LR
    subgraph Participants["Participants (simulés : participant-sim)"]
        PA[alpha-pay · beta-mobile · gamma-bank · delta-wallet]
    end
    subgraph Ops["Back-office"]
        OP[Opérateurs ops-*<br/>Postman / API]
    end
    subgraph IdP["Keycloak (realm switch)"]
        KC[client credentials clientId + secret<br/>authorization code + PKCE<br/>introspection]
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

    OP -- jeton --> KC
    PA -- "POST /v1/auth/token, puis Bearer" --> API
    OP --> API
    API -- "jeton client credentials · JWKS · introspection (5 s)" --> KC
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

</details>

| Bloc | Rôle |
|---|---|
| **switch-api** | Donne leur jeton aux participants, reçoit les paiements, décide en temps réel (via Blnk), annule, expose positions, événements et back-office. |
| **switch-notifier** | Livre l'outbox par webhooks signés, au moins une fois, avec relances ; reprend tout après un arrêt brutal. |
| **switch-cycles** | Résout les paiements restés en attente, clôture deux fois par jour, reprend une clôture interrompue. |
| **Blnk** | Seul détenteur des soldes : une position par participant et par cycle, crédit = limite, découvert interdit. |
| **Postgres (switch)** | Faits métier sans solde : paiements, cycles, outbox, fichiers de règlement, journal d'audit en ajout seul. |
| **Keycloak** | Identité des participants (client `clientId` + secret, jeton demandé via le switch) et des opérateurs (code + PKCE) ; introspection pour la révocation. |
| **Unleash** | Feature flags par environnement et par participant, relus toutes les 5 s. |
| **Alloy → Loki → Grafana** | Logs JSON de tous les services, 30 jours, recherche par référence de paiement ou par trace. |

Une seule image Docker, trois processus. Code : `src/@vendor` (socle) et `src/app/<feature>/{core,infrastructure,interface}`,
frontières vérifiées par `dependency-cruiser` (ADR-001). Décision de limite et modèle comptable : ADR-002.
