# SOUNIQO — System Architecture & Engineering Blueprint

**Version:** 3.0  
**Status:** Approved architecture baseline. Phase 0 is complete (the repository was empty); Phase 1 is approved to start.  
**Primary audience:** Claude Code implementation agent and product owner  
**Product:** Web-based, AI-assisted music discovery and streaming application  
**Repository strategy:** One TypeScript monorepo (`souniqo`, personal GitHub account)  

---

## Revision notes (3.0 vs 2.0)

This document supersedes version 2.0 (written under the earlier working name SonicFlow). The product owner made these decisions on 2026-12-18:

1. **Web only.** The native app (`apps/mobile`, React Native, Expo, Expo build services, secure-storage token handling and the native audio adapter) is removed from scope. Authentication is cookie based. A PWA ("Add to Home Screen") is possible later, and a native app could be added later as `apps/mobile` without restructuring the monorepo.
2. **No Kafka.** Kafka, topics, consumer groups and the transactional outbox table are removed. Durable playback events live in PostgreSQL (`playbackEvents`), are processed by BullMQ jobs, and a periodic sweeper job re-enqueues any event that was not processed. Old Phase 5 (Kafka) is deleted, so old Phase 6 is now Phase 5 and old Phase 7 is now Phase 6.
3. **Approved decisions.** Prisma is the approved ORM (ADR-005 is Accepted). Authentication is email + password (Argon2id) with short-lived access tokens and rotating refresh sessions delivered in HttpOnly cookies.
4. **Hosting.** Web on Vercel (Hobby plan, personal non-commercial use). API and worker run as **one process** on a Google Cloud Always Free e2-micro VM, with a flag to split the worker out later. Render's free web service is the fallback.
5. **Phase 1 scope narrowed.** Only `apps/web`, `apps/api`, `apps/worker`, `packages/config` and `packages/contracts` are created at first. Other packages are added when a feature first needs them.
6. **Capacity section made honest** about a single small VM and added latency from India.
7. **Gemini model ID** is no longer hard-coded; it must be confirmed in Google AI Studio before use.

---

## 0. Executive decisions

| Layer | Selected technology | Main responsibility |
|---|---|---|
| Web | **Next.js + TypeScript** | Responsive web experience (desktop and phone-sized screens), server rendering where useful |
| Routing | **Next.js App Router** | Web navigation and routing |
| UI components | **HeroUI v3** (React Aria Components; Tailwind CSS v4 as a build tool only) | Accessible, themed components. Apache-2.0. Styled through our design tokens; no utility classes in our code |
| Monorepo | **pnpm Workspaces + Turborepo** | One repository, task orchestration, caching, shared packages |
| Backend | **NestJS + TypeScript** | Versioned REST API and business rules |
| ORM | **Prisma** (approved) | Schema, migrations and typed DB access; CLI and client pinned to the same stable 7.x |
| Primary database | **PostgreSQL on Neon** | Durable source of truth |
| Vector search | **pgvector on PostgreSQL** | Later-stage semantic retrieval for recommendations |
| Cache and job queue | **Redis on Upstash + BullMQ** | Cache, delayed/retryable jobs, event-processing jobs, worker coordination |
| AI | **Gemini API** | Natural-language music discovery and optional recommendation explanations (exact model ID to be confirmed in Google AI Studio before use) |
| Music catalog/stream | **Audius API** | Search, track metadata, and available playable streams |
| Web hosting | **Vercel (Hobby)** | Next.js hosting, CDN and CI/CD for personal, non-commercial use |
| API + worker hosting | **Google Cloud Always Free e2-micro VM** (one process) | NestJS API with the worker running in the same process; Render free web service is the fallback |
| Containerization | **Docker** | Reproducible local infrastructure (Postgres, Redis) |
| Source control | **GitHub** | Single source repository, pull requests and CI |
| Load testing | **k6** | Concurrency, latency and throughput experiments |

### Architecture principles

1. Start as a **modular monolith**, not a collection of microservices.
2. Keep the web app, API and worker in one monorepo, but make them independently runnable. The API and worker may run in a single process on small hosting and be split later.
3. The API and worker share domain logic; do not duplicate business rules.
4. PostgreSQL is the source of truth. Redis is an acceleration and job-coordination layer, not the only copy of important business data.
5. Durable events (playback events) are written to PostgreSQL first. BullMQ then performs the background processing. A sweeper job re-enqueues anything not processed, so a Redis outage cannot lose an accepted event.
6. Audio bytes must flow directly from the authorized music provider/CDN to the client. Do not proxy audio through NestJS.
7. Gemini is optional and must never be on the critical path for search fallback, playback URL resolution or playback itself.
8. Scale based on measured bottlenecks. Architecture should permit horizontal scaling, but do not deploy unnecessary replicas or infrastructure before measurement.
9. Do not assume that free tiers provide production availability, always-on workers, unlimited bandwidth or commercial music rights.

---

## 1. Capacity assumptions and non-goals

“1,000 users” needs a precise definition. This design separates registered users from simultaneous load.

| Measure | Planning target | Meaning |
|---|---:|---|
| Registered accounts | 1,000 | Total accounts in PostgreSQL |
| Normal active concurrency | 50–100 | Approximate simultaneously active clients to plan initial capacity around |
| Load-test scenario | 1,000 virtual users | Stress test; not a claim of guaranteed capacity |
| API traffic test | 20 requests/second sustained, 100 requests/second burst | Starting profile; likely to be reduced if the single small VM cannot hold it. Revise from measurements and real user journeys |
| Media delivery | External provider/CDN | App infrastructure does not carry audio bytes |
| Architecture | Modular NestJS application; worker in the same process initially | Logical separation without premature microservices |
| Initial deployment | One API+worker process on one e2-micro VM (1 GB RAM) | Add capacity only after measurements |

These are **test goals and planning assumptions**, not a throughput guarantee. The planned host is a very small VM (shared vCPUs, 1 GB RAM), and API and worker share it, so sustained capacity may be well below the profile above. Actual capacity depends on API implementation, database query plans, memory pressure, Neon and Upstash limits, provider rate limits, network conditions and workload mix.

Latency note: the 250 ms p95 targets in Section 15 describe the API server itself, **measured close to the server**. The VM must be in a US region, so users in India will see roughly 200 ms of extra network round-trip time on every API call. Audio is unaffected because it streams directly from the provider/CDN.

**Do not claim any capacity figure without a load test on the deployed infrastructure.**

### Non-goals for initial release

- No native app. The product is web only (see Revision notes for how one could be added later).
- No Kubernetes.
- No microservice-per-domain architecture.
- No streaming message broker.
- No custom audio storage, transcoding or CDN.
- No audio streaming through the backend.
- No Gemini request for every song play or progress event.
- No database sharding or read replicas before evidence requires them.
- No assumption that Audius contains all mainstream Telugu, Hindi, Tamil, Bollywood or international commercial releases.
- No assumption that API availability automatically grants music redistribution or commercial streaming rights.

---

## 2. System context and top-level architecture

```mermaid
flowchart TB
  subgraph CLIENT[Client]
    WEB[Next.js Web App\nApp Router]
  end

  subgraph WEBEDGE[Web delivery]
    VERCEL[Vercel\nWeb hosting, CDN, CI/CD]
  end

  subgraph APIEDGE[API edge]
    HTTPS[HTTPS endpoint / reverse proxy]
    RL[Rate limits, request IDs, CORS, validation]
  end

  subgraph BACKEND[NestJS modular backend]
    AUTH[Auth and Sessions]
    USERS[Users and Preferences]
    CATALOG[Catalog and Search]
    PROVIDERS[Music Provider Adapter]
    LIBRARY[Library, Likes and Playlists]
    PLAYBACK[Playback Sessions]
    LISTEN[Listening Event Ingestion]
    RECO[Recommendation Service]
    AI[Gemini Integration]
  end

  subgraph DATA[Data and coordination]
    PG[(Neon PostgreSQL)]
    VEC[(pgvector extension)]
    REDIS[(Upstash Redis)]
    BULL[BullMQ Queues]
  end

  subgraph WORKER[Worker processors]
    EVJOBS[Playback Event Processors]
    SWEEP[Unprocessed Event Sweeper]
    JOBS[Recommendation Refresh Jobs]
    AIJOBS[AI Intent / Explanation Jobs]
    MAINT[Maintenance Jobs]
  end

  subgraph EXT[External providers]
    AUDIUS[Audius API]
    CDN[Audius / Provider Audio CDN]
    GEMINI[Gemini API]
  end

  WEB --> VERCEL
  VERCEL --> HTTPS
  WEB --> HTTPS
  HTTPS --> RL
  RL --> AUTH
  RL --> USERS
  RL --> CATALOG
  RL --> LIBRARY
  RL --> PLAYBACK
  RL --> LISTEN
  RL --> RECO
  RL --> AI

  AUTH --> PG
  USERS --> PG
  CATALOG --> PG
  CATALOG --> REDIS
  PROVIDERS --> AUDIUS
  CATALOG --> PROVIDERS
  LIBRARY --> PG
  PLAYBACK --> PG
  PLAYBACK --> PROVIDERS
  LISTEN --> PG
  LISTEN --> BULL
  BULL --> EVJOBS
  BULL --> SWEEP
  BULL --> JOBS
  BULL --> AIJOBS
  BULL --> MAINT
  EVJOBS --> PG
  EVJOBS --> BULL
  SWEEP --> PG
  SWEEP --> BULL
  JOBS --> PG
  JOBS --> REDIS
  AIJOBS --> GEMINI
  AIJOBS --> PG
  AI --> GEMINI
  RECO --> PG
  RECO --> VEC
  RECO --> REDIS

  WEB -. audio stream direct .-> CDN
  PLAYBACK -. returns playable URL .-> WEB
```

### Important interpretation

- The boxes inside **NestJS modular backend** are modules in one application, not separate network services.
- `apps/worker` is a separately runnable process from the same monorepo. It consumes BullMQ jobs and uses the same domain packages and database layer. In the initial deployment the worker processors are **also loaded inside the API process** (flag `RUN_WORKER=true`), because a small free host cannot run two processes comfortably. The same code can later run as a separate process (`apps/worker` with `RUN_WORKER=false` on the API).
- BullMQ schedules and executes bounded work items. PostgreSQL holds the durable record of what has to be processed.
- The web app is deployed on Vercel. The NestJS API is a separate deployment on a different host. Vercel's web security features do not automatically protect a separately hosted API domain, so the API host needs its own TLS, rate limits and observability.

---

## 3. Monorepo structure

Use a single GitHub repository managed by pnpm Workspaces and Turborepo. Vercel can create a deployment project from a sub-directory of a monorepo.

Phase 1 creates only the entries marked **(P1)**. Entries marked *(later)* are added when a feature first needs them.

```text
souniqo/
├── apps/
│   ├── web/                         # (P1) Next.js App Router web application
│   │   ├── src/app/                 # Routes, layouts, loading/error boundaries
│   │   ├── src/components/          # Web UI components
│   │   ├── src/features/            # Web feature composition
│   │   └── next.config.ts
│   │
│   ├── api/                         # (P1) NestJS HTTP API bootstrap/controllers
│   │   └── src/
│   │
│   └── worker/                      # (P1) NestJS application-context worker bootstrap
│       └── src/
│
├── packages/
│   ├── config/                      # (P1) Shared TypeScript/ESLint/Prettier config
│   ├── contracts/                   # (P1) Shared Zod schemas and API types
│   ├── api-client/                  # (later) Typed client used by the web app
│   ├── domain/                      # (later) Framework-independent business use cases
│   ├── database/                    # (later) Prisma schema, migrations, DB client
│   ├── music-providers/             # (later) Provider interface and Audius adapter
│   ├── jobs/                        # (later) BullMQ processors shared by api and worker
│   └── shared/                      # (later) Small cross-platform utilities only
│
├── infra/
│   ├── compose.yaml                 # (P1) Local PostgreSQL (pgvector image) and Redis
│   ├── docker/                      # Dockerfiles if/when needed
│   └── deployment/                  # Deployment notes and service configs
│
├── docs/
│   ├── architecture/
│   │   ├── architectureBlueprint.md   # this document
│   │   ├── system-architecture.md
│   │   ├── data-model.md
│   │   ├── api-contracts.md
│   │   └── adr/
│   ├── runbooks/
│   └── learning-notes/
│
├── .github/workflows/               # CI checks
├── .env.example                     # (P1) Names/placeholders only; no secrets
├── .gitignore                       # (P1)
├── package.json                     # (P1)
├── pnpm-workspace.yaml              # (P1)
├── pnpm-lock.yaml
├── turbo.json                       # (P1)
└── README.md                        # (P1)
```

### Package ownership rules

| Package/app | Owns | Must not own |
|---|---|---|
| `apps/web` | Web routes, page composition, web UI | Database access, provider secrets, business rules duplicated from API |
| `apps/api` | HTTP controllers, guards, interceptors, validation, HTTP bootstrap | Audio byte proxying, long-running queue work in request handlers |
| `apps/worker` | Worker bootstrap (application context) | Duplicated domain logic and duplicate database schema |
| `packages/config` | Shared TypeScript, ESLint and Prettier configuration | Runtime code |
| `packages/contracts` | Runtime validation schemas and inferred request/response types | Database models, secrets, service implementation |
| `packages/api-client` *(later)* | Typed HTTP calls and response handling | Server-only code or DB client |
| `packages/domain` *(later)* | Use cases, domain rules, interfaces | Framework-specific controllers or UI |
| `packages/database` *(later)* | Prisma schema/migrations and shared DB access | Frontend imports |
| `packages/music-providers` *(later)* | Audius API integration and normalized provider contracts | Frontend-specific response models |
| `packages/jobs` *(later)* | BullMQ queue definitions and processors used by both the API process (when `RUN_WORKER=true`) and `apps/worker` | Controllers, UI |
| `packages/shared` *(later)* | Pure utilities safe for browser and server | Environment access or server secrets |

### Shared code policy

Share types, schemas, API client logic and pure business utilities. Keep web-specific UI inside `apps/web`.

### Turborepo tasks

Configure root scripts and `turbo.json` for:

- `dev`: run requested app(s) in development mode.
- `build`: build all affected apps/packages.
- `lint`: lint all workspaces.
- `typecheck`: type-check all TypeScript workspaces.
- `test`: run unit/integration tests.
- `test:e2e`: run selected end-to-end tests (added when there is something to test).
- `db:generate`: generate Prisma client (added with `packages/database`).
- `db:migrate`: apply migrations in the intended environment (added with `packages/database`).
- `db:seed`: insert development-only seed data (added with `packages/database`).

Define task dependencies correctly: packages build/typecheck before apps that consume their outputs. Never cache secrets or environment-specific outputs. Use Turborepo Remote Cache only as a build cache; it is not application runtime infrastructure.

---

## 4. Application responsibilities and request boundaries

### 4.1 Next.js web app

Use the **App Router**. Use Server Components for server-rendered page composition and data fetching where useful; use Client Components for interactive controls such as the audio player, playlist editing and client-side state. The web app should call the NestJS API for product data and business operations. The layout must work on phone-sized screens, and the site may later be made installable as a PWA ("Add to Home Screen").

Do not create a second competing backend in Next.js Route Handlers or Server Actions. Route Handlers or rewrites may be used for narrow web-specific concerns, such as proxying API calls so the browser sees a single origin (see Section 14.6), only when explicitly approved. The NestJS API remains the canonical business API.

The audio player is a Client Component built on the browser's audio capabilities. Validate the chosen approach against required features: streaming URL playback, queue management, seeking, keyboard and media-key controls, and behavior when the tab is in the background.

#### 4.1.1 Web app as built (slice 2d)

What the code does today, verified in real Chrome against the real API and Audius (ADR-020).

| Piece | Behaviour |
|---|---|
| Frame | `AppFrame` in the root layout decides what surrounds a page: members get the sidebar and player (`shell`), visitors get the page alone, and a visitor on a members-only page is sent to `/login`. The rule is one pure function (`frameModeFor`). |
| Player | One `<audio>` element lives in the root layout (`PlayerProvider`), so playback survives navigation. All logic is in `PlayerController`, a plain class with no React, tested with a fake audio element. The page subscribes to two channels: state (queue, status) and position (changes about four times a second), so lists do not re-render every tick. |
| Play links | Asked for when a track starts, never stored. A paused track gets a new link on resume when the old one has under 30 s left. If the audio fails midway, one new link is fetched and playback continues from the same second; a second failure before it plays again is reported. A removed track is skipped with a notice (at most three in a row). |
| Lists | `TrackListLoader` (plain class) loads a list page by page: first page, Load more, retry, cancelling when the search or genre changes. A late answer from an older request is ignored. |
| Search | Runs on Enter; the text lives in `/search?q=`. The page cleans the text the way the API does and does not call the API for an empty or over-long search. |
| Look | Layout follows Apple Music's desktop web player (sidebar, top player bar, cover rows). Palette is warm neutrals only; the accent is the text colour itself. All colours are tokens in `globals.css`. |
| Media keys | `navigator.mediaSession` shows the track on the lock screen and routes the media keys and headphone buttons to the player. |

#### 4.1.2 Library web UI as built (slices 3d and 3e)

What the code does today, verified in real Chrome (57 checks on desktop and a 390 px phone) against the real API (ADR-021).

| Piece | Behaviour |
|---|---|
| Hearts | `LikeStates` (plain class, no React): one place that knows which songs are liked. A list asks about its songs in batches of 50, however often it re-renders. A press flips the heart at once; requests for one song go out one at a time and the last press wins; if the server refuses, the heart goes back to what the server last confirmed and a notice appears. `reset()` on logout throws away answers to older questions. |
| Playlists in the sidebar | `PlaylistsStore` (plain class): loads once after login, keeps the list newest change first, and refreshes in place without flicker (a failed refresh keeps showing the old list). Create, rename, delete and add-song report `created`, `renamed`, `deleted`, `added`, `alreadyThere` or `failed` with words for the person. |
| Library provider | `LibraryProvider` creates both and wires them to login and logout. Hooks read one song's heart (`useLikeState`) or the playlists, so a row re-renders only when its own heart changes. |
| Recording plays | `PlayerController` calls `onTrackStarted` once when a song actually starts playing (the first `playing` event after the person, Next, Previous or the end of the last song started it). Resume, a restart after an expired link and audio-error recovery do not count. A failure while reporting is swallowed: it never interrupts the music. |
| Lists | `TrackListLoader` and `useTrackList` are generic over the item, so search, Liked Songs, Recently Played and a playlist share one loader and one view (`TrackListView`: loading shapes, reason with "Try again", empty message, rows, "Load more"). The loader can edit what is on screen (`edit`) and start again (`reload`). |
| Playlist page | Moves and removes change the screen first (`moveItem`, `removeItem`, pure functions), then call the API; if it fails, a notice appears and the list reloads to match the server. Play and Shuffle use only songs that can still be played. |
| Menus and dialogs | HeroUI `Dropdown` (with a submenu for Add to playlist), `Modal` for the name, `AlertDialog` for delete, `Toast` for notices. The name is checked with the same schema as the API before it is sent. |
| Phones | The sidebar's Library section is hidden; Library becomes a third tab in the bottom bar and opens `/library`. Rows show only the cover, title, heart and "…". |

### 4.2 NestJS API

The API is stateless and responsible for:

- Authentication and authorization.
- Validating input and response contracts.
- Enforcing playlist/session/user ownership.
- Applying business rules.
- Reading/writing PostgreSQL through domain/repository boundaries.
- Reading/writing cache keys.
- Resolving provider stream URLs.
- Inserting durable listening events and enqueuing their BullMQ jobs.
- Enqueuing other BullMQ jobs when background work is needed.
- Returning request IDs and consistent errors.

### 4.3 Worker

The worker runs the BullMQ processors. It is a separate entry point in the monorepo (`apps/worker`), and the same processors can be loaded inside the API process when `RUN_WORKER=true`. It contains:

- Playback event processors and the unprocessed-event sweeper.
- Processors for recommendation refresh, AI tasks and scheduled maintenance.
- Bounded concurrency, retries and graceful shutdown.

The API must continue serving normal read/playback requests when the worker is unavailable or Redis is down. Accepted events remain in PostgreSQL until processing recovers.

---

## 5. Main backend modules

All modules initially live inside one NestJS backend application and use explicit module/service boundaries.

| Module | Responsibility | Main tables/services |
|---|---|---|
| `AuthModule` | Register, login, refresh, logout, device sessions | `users`, `userSessions` |
| `UsersModule` | User profile, preferences, settings | `users`, `userPreferences` |
| `CatalogModule` | Search, track details, trending, metadata cache | `tracks`, provider adapter, Redis |
| `MusicProvidersModule` | Audius client and normalized provider interface | `MusicProvider`, `AudiusProvider` |
| `LibraryModule` | Likes, saved tracks and playlists | `playlists`, `playlistTracks`, `userTrackLikes` |
| `PlaybackModule` | Playback URL resolution and playback sessions | `playbackSessions`, provider adapter |
| `ListeningEventsModule` | Event validation, idempotency, durable insert, job enqueue | `playbackEvents`, BullMQ |
| `RecommendationsModule` | Candidate generation, ranking, cache, vector retrieval later | `userPreferences`, `recommendationItems`, `trackEmbeddings` |
| `AiModule` | Gemini request orchestration, schemas, rate limits and fallback | Gemini adapter, `aiUsage`, optional response cache |
| `HealthModule` | Liveness/readiness endpoints | dependency health checks |

### Module dependency direction

```mermaid
flowchart TD
  HTTP[HTTP Controllers / Guards] --> USECASES[Domain Use Cases]
  USECASES --> REPO[Repository Interfaces]
  USECASES --> MUSIC[Music Provider Interface]
  USECASES --> JOBPORT[Job Publisher Interface]
  REPO --> DB[PostgreSQL / Prisma implementation]
  MUSIC --> AUD[Audius Adapter]
  JOBPORT --> REDIS[BullMQ adapter]
  WORKER[Worker processors] --> USECASES
```

Do not let controllers call Prisma directly. Controllers validate/authorize and delegate to application services/use cases. The worker calls the same use cases or dedicated processor handlers, not controller code.

---

## 6. Critical end-to-end flows

### 6.1 Search and browse tracks

```mermaid
sequenceDiagram
  autonumber
  participant Client as Next.js Web
  participant API as NestJS API
  participant Redis as Redis Cache
  participant DB as Neon PostgreSQL
  participant Adapter as Music Provider Adapter
  participant Audius as Audius API

  Client->>API: GET /v1/tracks/search?q=...&limit=...&cursor=...
  API->>Redis: GET catalog:search:{queryHash}
  alt Cache hit
    Redis-->>API: Normalized cached page
  else Cache miss
    API->>Adapter: searchTracks(query, cursor)
    Adapter->>Audius: Search API request
    Audius-->>Adapter: Provider-specific response
    Adapter-->>API: Normalized track page
    API->>DB: Upsert only useful metadata (if persistence is needed)
    API->>Redis: SETEX normalized result
  end
  API-->>Client: data + nextCursor
```

Rules:

1. Provider response types are normalized inside `packages/music-providers`.
2. Do not expose raw Audius response objects as public API contracts.
3. Cache normalized data with bounded TTLs.
4. Search must support bounded pagination and query-length limits.
5. Do not persist every search result indefinitely. Persist track metadata when it is referenced by a playlist, like, listening event or recommendation, or when caching has a clear benefit.

### 6.2 Playback startup

```mermaid
sequenceDiagram
  autonumber
  participant Client as Web Player
  participant API as NestJS API
  participant DB as PostgreSQL
  participant Provider as Audius Adapter
  participant Audius as Audius API
  participant CDN as Provider Audio CDN

  Client->>API: POST /v1/playback/sessions { trackId, deviceId }
  API->>DB: Validate track/session/user context
  API->>Provider: resolvePlayback(track.providerTrackId)
  Provider->>Audius: Resolve stream endpoint
  Audius-->>Provider: Playable redirect / URL / availability
  Provider-->>API: Normalized PlaybackResolution
  API->>DB: Insert playbackSession
  API-->>Client: sessionId + streamUrl + track metadata
  Client->>CDN: Stream audio directly
  CDN-->>Client: Audio bytes
```

Rules:

- NestJS returns a playable provider URL or a provider-supported redirect response; the client fetches audio bytes directly from the provider/CDN.
- Do not proxy or buffer the audio stream through API servers.
- Never permanently store an expiring/signed stream URL as the track's canonical URL.
- Handle unavailable, region-restricted or non-streamable tracks explicitly.
- A playback session record is app metadata/analytics; it does not itself grant music rights.
- Respect Audius endpoint behavior and licensing/usage conditions.

### 6.3 Listening event and background processing

The player sends events such as `started`, periodic `progress`, `completed` and `skipped`. Do not send progress every second; use a coarse interval only when required by product analytics.

```mermaid
flowchart TD
  A[Client player emits event] --> B[POST event with Idempotency-Key]
  B --> C[Authenticate and validate session ownership]
  C --> D{Duplicate idempotency key?}
  D -- Yes --> E[Return previously accepted result]
  D -- No --> F[Insert playbackEvents row\nunique idempotency key, processedAt NULL]
  F --> G[Commit transaction]
  G --> H[Return 202 Accepted]
  G --> I[Enqueue BullMQ job\njobId = event id]
  I --> J[Event processor in worker]
  J --> K[One DB transaction:\ninsert processedEvents row\nupdate dailyTrackStats and preference signals\nset processedAt]
  K --> L[Enqueue recommendation refresh]
  L --> M[Recommendation worker updates recommendationItems and Redis cache]
  S[Sweeper job runs periodically] --> T[Find playbackEvents with processedAt NULL older than threshold]
  T --> I
```

#### Durability and idempotency requirements

- The `playbackEvents` row is the durable record. It is inserted in a PostgreSQL transaction together with its unique idempotency key. The API returns `202 Accepted` once the row is committed.
- After the commit, the API enqueues a BullMQ job whose **job ID is the event ID**. If Redis is unavailable at that moment, the API still returns success. The event is safe in PostgreSQL and the sweeper will enqueue it later.
- A periodic **sweeper job** selects events where `processedAt IS NULL` and `receivedAt` is older than a threshold, and re-enqueues them. The sweeper interval and threshold are configuration values. Keep the interval modest (for example every few minutes) because repeating jobs consume Redis commands on a free tier.
- BullMQ job IDs only deduplicate while the job still exists in Redis, and jobs can be delivered more than once. Therefore **processors must be idempotent in the database**: in a single transaction, insert `(consumerName, eventId)` into `processedEvents` with `ON CONFLICT DO NOTHING`; only when a row was inserted apply the aggregate updates and set `processedAt`.
- Do not store secrets, signed URLs or unnecessary personal information in job payloads. The payload is the event ID only; the processor loads the row.

#### Where each tool fits

| PostgreSQL | BullMQ + Redis |
|---|---|
| Durable record of every accepted event (`playbackEvents`) | Fast dispatch of work items |
| Idempotency keys and processed-event markers | Retry, delay and backoff policy per job |
| Source for the sweeper to find unprocessed work | Concurrency control and scheduling |
| Aggregates (`dailyTrackStats`, preference signals) | Repeating jobs such as the sweeper and maintenance |

Do not put every API request into a queue. Do not make Redis the only place an accepted event exists.

If measured load later requires a durable streaming broker with replay and multiple independent consumers, revisit the decision through a new ADR. It is not part of the current scope.

---

## 7. Data architecture

Use **PostgreSQL on Neon** as the system of record. Use pgvector only after baseline recommendations work. The ORM is **Prisma** (approved). Pin the `prisma` CLI and `@prisma/client` to the **same stable 7.x version**. On 2026-12-18 the `prisma` CLI's npm `latest` tag pointed to an 8.0 release candidate while `@prisma/client` latest was a stable 7.x, so never install either with a floating tag. Use reviewed raw SQL for performance-sensitive queries and for anything the Prisma schema cannot express (for example partial indexes).

### 7.1 Core relational model

```mermaid
erDiagram
  USERS ||--o{ USER_SESSIONS : has
  USERS ||--o{ PLAYLISTS : owns
  USERS ||--o{ USER_TRACK_LIKES : likes
  USERS ||--o{ PLAYBACK_SESSIONS : starts
  USERS ||--o{ PLAYBACK_EVENTS : generates
  USERS ||--|| USER_PREFERENCES : has
  PLAYLISTS ||--o{ PLAYLIST_TRACKS : contains
  TRACKS ||--o{ PLAYLIST_TRACKS : appearsIn
  TRACKS ||--o{ USER_TRACK_LIKES : likedBy
  TRACKS ||--o{ PLAYBACK_SESSIONS : playedIn
  PLAYBACK_SESSIONS ||--o{ PLAYBACK_EVENTS : records
  USERS ||--o{ RECOMMENDATION_ITEMS : receives
  TRACKS ||--o{ RECOMMENDATION_ITEMS : recommended
  TRACKS ||--o| TRACK_EMBEDDINGS : representedBy
```

### 7.2 Tables

**Naming (ADR-015):** tables and columns are camelCase, for example `userSessions` and `refreshTokenHash`. Prisma model names are PascalCase types mapped to these table names with `@@map`. Raw SQL must quote identifiers, for example `SELECT "userId" FROM "userSessions"`.

| Table | Key fields | Purpose / constraints |
|---|---|---|
| `users` | `id`, `emailNormalized`, `passwordHash`, `displayName`, `status`, timestamps | Unique normalized email, with a database CHECK that it is already trimmed and lowercase; Argon2id password hash |
| `userSessions` | `id`, `userId`, `familyId`, `refreshTokenHash`, `userAgent`, `createdAt`, `expiresAt`, `rotatedAt`, `revokedAt` | One row per issued refresh token; store the SHA-256 hash only. Refresh rotates: using a token sets `rotatedAt` and inserts a new row in the same `familyId`; presenting an already-rotated token revokes the whole family (theft signal). Indexes on `userId`, `familyId`, `expiresAt` |
| `tracks` | `id`, `provider`, `providerTrackId`, `title`, `artistName`, `albumName`, `artworkUrl`, `durationMs`, `genre`, `isStreamable`, `metadataUpdatedAt` | Unique `(provider, providerTrackId)`; no permanent temporary stream URL |
| `playlists` | `id`, `ownerId`, `name`, timestamps | Index `(ownerId, updatedAt DESC)`. Private only: there is no visibility column (ADR-021) |
| `playlistTracks` | `playlistId`, `trackId`, `position`, `createdAt` | Primary key `(playlistId, trackId)` (a song once per playlist); unique `(playlistId, position)` that is DEFERRABLE so one statement can renumber several rows; positions run 0, 1, 2 with no gaps; reorder under a row lock |
| `userTrackLikes` | `userId`, `trackId`, `createdAt` | Composite primary key `(userId, trackId)`; `createdAt` is `timestamptz(3)` (milliseconds, so a page cursor made in JavaScript cannot skip rows); index `(userId, createdAt DESC, trackId DESC)` |
| `userTrackPlays` | `userId`, `trackId`, `lastPlayedAt`, `playCount` | Composite primary key `(userId, trackId)`: one row per song, updated in place by an atomic upsert (count + 1, the time never moves back). This is "Recently played"; the full log of plays stays `playbackEvents` in Phase 4 |
| `playbackSessions` | `id`, `userId`, `trackId`, `deviceId`, `startedAt`, `lastProgressAt`, `endedAt`, `status` | Index `(userId, startedAt DESC)` |
| `playbackEvents` | `id`, `userId`, `sessionId`, `trackId`, `eventType`, `occurredAt`, `receivedAt`, `idempotencyKey`, `processedAt`, `payload` | Unique idempotency key scoped to user/session; `processedAt` is NULL until the event processor finishes; JSONB payload size-limited |
| `processedEvents` | `consumerName`, `eventId`, `processedAt` | Composite primary key; `consumerName` is the processor/job name (for example `daily-stats`, `preference-signals`); protects each processor from duplicate side effects |
| `dailyTrackStats` | `trackId`, `statDate`, `playCount`, `completionCount` | Unique `(trackId, statDate)`; atomic upsert aggregation |
| `userPreferences` | `userId`, `preferredGenres`, `preferredArtists`, `updatedAt` | Initial preference signals; JSONB acceptable until query patterns justify normalization |
| `recommendationItems` | `userId`, `trackId`, `score`, `reasonCode`, `source`, `generatedAt`, `expiresAt` | Index `(userId, generatedAt DESC)`; do not store only opaque AI prose |
| `trackEmbeddings` | `trackId`, `embedding`, `model`, `generatedAt` | Optional pgvector table; only metadata-derived embeddings unless rights permit more |
| `aiUsage` | `id`, `userId`, `task`, `model`, `createdAt`, `status`, `tokenCount` | Rate/cost accounting and abuse monitoring; record only required metadata |

### 7.3 Indexing baseline

- Unique index on `users(emailNormalized)`.
- Unique `(provider, providerTrackId)` on `tracks`.
- `playlists(ownerId, updatedAt DESC)`.
- `playlistTracks(playlistId, position)`.
- `userTrackLikes(userId, createdAt DESC)`.
- `playbackSessions(userId, startedAt DESC)`.
- `playbackEvents(userId, occurredAt DESC)`.
- Unique `(userId, idempotencyKey)` or `(sessionId, idempotencyKey)` depending on the endpoint's idempotency scope.
- `playbackEvents(receivedAt)` partial index `WHERE processedAt IS NULL`, used by the sweeper.
- `dailyTrackStats(statDate, playCount DESC)` if used by trending queries.
- `recommendationItems(userId, generatedAt DESC)`.

Indexes must be justified by real query predicates, joins or sorts. Every index has write and storage cost. Use `EXPLAIN (ANALYZE, BUFFERS)` on representative queries before/after adding indexes.

### 7.4 Database rules

- Use a pooled Neon connection string for runtime traffic. Use a direct connection where migration tooling or session-level features require it.
- Keep pool sizes bounded. Calculate total possible connections as `API processes × per-process pool + separate worker processes × per-process pool`. With the single-process deployment there is one pool.
- Use transactions for playlist reorder, session refresh rotation, inserting a playback event, and each event-processor run (dedupe row + aggregate update + `processedAt`).
- Use parameterized queries; never concatenate untrusted user input into SQL.
- Prefer keyset pagination for long listening history, using `(occurredAt, id)` cursor pairs.
- Do not compute trending or recommendations by scanning raw listening events on every homepage request.
- Use atomic `INSERT ... ON CONFLICT DO UPDATE` for aggregates.
- Keep analytics/event payloads bounded. Do not store large provider blobs unnecessarily.
- Use soft deletion only when there is an actual recovery/audit requirement; otherwise define deliberate deletion and retention policies.

### 7.5 Query optimization learning protocol

For each important endpoint, document:

1. The user-visible request and response.
2. SQL generated by Prisma (enable query logging).
3. Query count and connection usage.
4. `EXPLAIN (ANALYZE, BUFFERS)` output.
5. Indexes used and rows scanned.
6. p50/p95 latency before and after the change.
7. Write amplification/storage trade-offs from any new index/cache.

Do not accept “optimized” claims without measured evidence.

---

## 8. REST API design

All public backend endpoints use `/v1`. Use OpenAPI generation from NestJS or shared contract schemas to keep `packages/contracts` and `packages/api-client` synchronized. Use Zod schemas in shared contracts where feasible; avoid independently maintained duplicate request/response types.

### Authentication and account

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/v1/auth/register` | Create account |
| `POST` | `/v1/auth/login` | Authenticate; sets HttpOnly cookies |
| `POST` | `/v1/auth/refresh` | Rotate refresh session |
| `POST` | `/v1/auth/logout` | Revoke current session and clear cookies |
| `GET` | `/v1/me` | Current user |
| `PATCH` | `/v1/me` | Update profile/preferences |
| `GET` | `/v1/me/sessions` | List active sessions/devices |
| `DELETE` | `/v1/me/sessions/:sessionId` | Revoke a session |

### Catalog and playback

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/v1/tracks/search?q=&limit=&cursor=` | Search the provider (built, slice 2c) |
| `GET` | `/v1/tracks/trending?genre=&limit=&cursor=` | Trending tracks, optional genre (built, 2c) |
| `GET` | `/v1/tracks/:trackId` | Track details (built, 2c) |
| `GET` | `/v1/tracks/:trackId/stream` | A fresh play link `{ url, expiresAt }` as JSON, never stored (built, 2c; replaces the "resolve a URL" step until playback sessions arrive in Phase 4) |
| `POST` | `/v1/playback/sessions` | Create playback session and resolve playable URL |
| `POST` | `/v1/playback/sessions/:sessionId/events` | Submit started/progress/completed/skipped event |
| `POST` | `/v1/playback/sessions/:sessionId/stop` | Mark session stopped |
| `GET` | `/v1/me/history?cursor=` | Recently played, one row per song (built, 3b). `POST /v1/me/history` notes a start (204) |

### 8.1 Catalog as built (slice 2c)

What the code does today, verified against the real Audius and in real Chrome (ADR-019).

| Piece | Behaviour |
|---|---|
| Where it lives | `apps/api/src/musicProviders/` (the Audius adapter and its safety layers) and `apps/api/src/catalog/` (service, track store, cache, controller). The service depends on the small `MusicProvider` interface, never on Audius, so tests use a fake and a second source stays possible. |
| Audius client | 4 s per attempt, 6 s in total, one retry (honouring `Retry-After` up to 2 s), 4 MB body cap, redirects not followed automatically, a circuit breaker (5 failures open it for 30 s, then one test call), and a pacer at 8 requests a second (Audius allows 10). |
| What we keep | An allow-list Zod schema reads about 12 of Audius's roughly 100 track fields. `duration` is seconds and becomes milliseconds. A track is playable only if all five Audius flags agree. A bad `artwork` shape means "no artwork", never a dropped track (the live test found that `artwork.mirrors` is a list, which once rejected every real track). |
| Track ids | Our own UUIDs. The Audius id never leaves the API. `/v1/tracks/:id` accepts only a UUID. |
| Saving | Each page is saved with about 3 queries (read, insert new playable tracks, one transaction of updates for rows that are stale or changed). A race between two requests saving the same tracks is handled. A track we have never stored and cannot play is not saved. |
| Cache | Result pages in Redis: search is fresh for 60 s and trending for 120 s; an older copy is kept 6 hours and served if Audius fails. Every Redis problem counts as "nothing cached" and each call gives up after 250 ms. Search text is normalised (Unicode form, spacing, case) before hashing, so the same search shares one entry. Keys: `catalog:search:v1:{hash(text, limit, offset)}` and `catalog:trending:v1:{genre or all}:{offset}:{limit}`. |
| Track details | Read from Postgres by primary key (no separate Redis entry). A row older than 12 hours is refreshed from Audius; if that fails the stored copy is served. |
| Play link | `resolveStream` asks Audius for the redirect, checks the address (https, no credentials, no IP address or internal name), and returns `{ url, expiresAt }`. It is never written to Postgres or Redis, and the response is `no-store`. A removed track answers 410 and is remembered as unplayable. |
| Monthly budget | A Redis counter per month. Warnings at 80% and 95%; from 95% trending and track refreshes are refused; search stops only past 100%; play links are never refused. If the counter breaks, calls go through. |
| Limits | Per IP: search and trending 30/min, track and play link 60/min. Per user: 120 searches an hour (the IP limiter runs before login is checked, so it cannot see the user). All in memory, like the auth limits. |
| Errors | 400 `VALIDATION_ERROR` (with the field), 401, 404 `NOT_FOUND`, 410 `TRACK_UNAVAILABLE`, 429 `RATE_LIMITED`, 502 `UPSTREAM_UNAVAILABLE`, 503 `SERVICE_UNAVAILABLE`. |

Redis memory is the one risk to watch: every distinct search is an entry kept for 6 hours. The per-user limit bounds one account; on Upstash also set the eviction policy to `allkeys-lru`.

### Library and playlists (built, slices 3a to 3c)

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/v1/me/playlists` | List owned playlists (summary: name, song count, total length, up to 4 cover URLs, `updatedAt`), newest change first |
| `POST` | `/v1/me/playlists` | Create playlist `{ name }` (201) |
| `GET` | `/v1/playlists/:playlistId` | Read an owned playlist with its songs, in order, 50 a page; someone else's is a plain 404 |
| `PATCH` | `/v1/playlists/:playlistId` | Rename |
| `DELETE` | `/v1/playlists/:playlistId` | Delete (204) |
| `POST` | `/v1/playlists/:playlistId/tracks` | Add a song `{ trackId }`: 201 added, 200 `added: false` if already there, 404 unknown song, 409 `LIMIT_REACHED` |
| `DELETE` | `/v1/playlists/:playlistId/tracks/:trackId` | Remove a song (204) |
| `PUT` | `/v1/playlists/:playlistId/tracks/:trackId/position` | Move a song `{ position }`; a place past the end is clamped; answers `{ playlist }` |
| `PUT` | `/v1/me/likes/:trackId` | Like (204, idempotent) |
| `DELETE` | `/v1/me/likes/:trackId` | Unlike (204, idempotent) |
| `GET` | `/v1/me/likes?cursor=` | Liked songs, newest first |
| `GET` | `/v1/me/likes/status?trackIds=a,b` | Which of up to 50 songs are liked |

### 8.2 Library as built (slices 3a to 3c)

What the code does today, verified by API tests against real Postgres and Redis and in real Chrome (ADR-021).

| Piece | Behaviour |
|---|---|
| Where it lives | `apps/api/src/library/` (likes, history and playlists, each a controller, a service and a store that holds the SQL). Shapes and limits are in `packages/contracts/src/library.ts`, so the API, the website and the tests share one definition. |
| Ownership | Every query is scoped by the logged-in user. Another person's playlist answers 404, not 403, so ids cannot be probed. |
| Limits | Name 1 to 100 characters (counted as characters, an emoji is one), trimmed, spaces collapsed, control and text-direction characters refused. 100 playlists per user, 1,000 songs per playlist, lists in pages of 50. The ceilings answer 409 `LIMIT_REACHED`. |
| Paging | Likes and history page by the keyset `(time, trackId)`; a playlist pages by position. A cursor is an opaque string; a damaged one is 400. A page never repeats or skips a row while the list changes underneath it. |
| Concurrency | A change to one playlist takes `SELECT ... FOR UPDATE` on its row, so two tabs cannot leave gaps or duplicates in `position`. Creating a playlist takes `FOR NO KEY UPDATE` on the user row, so two creates cannot both pass the cap of 100. |
| Liked and played songs | Stored by track id. A song that was taken down stays in the list with `isAvailable: false` (the website greys it out and will not play it). |
| History | `POST /v1/me/history` is one atomic upsert: the count goes up by one and `lastPlayedAt` never moves back. 204 with no body. |
| Rate limits | Per IP, in memory like the others: like and unlike 60 a minute, history 200 a minute, playlist changes 60 a minute. |
| Errors | 400 `VALIDATION_ERROR`, 401, 404 `NOT_FOUND`, 409 `LIMIT_REACHED`, 429 `RATE_LIMITED`, 503 `SERVICE_UNAVAILABLE`. |

### Recommendations and AI

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/v1/me/recommendations` | Return precomputed/cached recommendations |
| `POST` | `/v1/ai/music-search` | Parse natural-language intent into validated filters |
| `POST` | `/v1/ai/recommendations/explain` | Explain already-selected recommendations |

### Health

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/health/live` | Process liveness only |
| `GET` | `/health/ready` | Readiness for dependencies required to serve core API traffic |

### API conventions

Success response:

```json
{
  "data": {},
  "meta": {
    "nextCursor": null,
    "requestId": "req_example"
  }
}
```

Error response:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request is invalid.",
    "requestId": "req_example"
  }
}
```

Use `400` invalid input, `401` unauthenticated, `403` forbidden, `404` missing, `409` conflict, `429` rate limited, `502` upstream provider failure, `503` required dependency unavailable. Do not expose SQL details, stack traces, secret values or raw provider tokens.

### API contract rules

- Every list endpoint has a bounded `limit` and cursor/page strategy.
- Validate all incoming DTOs and provider/LLM output.
- Require `Idempotency-Key` for event ingestion and operations where duplicate execution has side effects.
- Enforce ownership through authenticated identity in database predicates, not a user ID trusted from the request body.
- Set request timeout budgets for external providers and AI calls.
- Include `requestId` in logs and error responses.

---

## 9. Redis and BullMQ design

### 9.1 Redis usage

Redis is used for:

- Cache-aside reads for track metadata, search, trending and recommendation results.
- BullMQ job state and coordination.
- Short-lived locks for expensive refreshes where needed.
- Rate-limit counters if the chosen rate-limit implementation uses Redis.

Redis is **not** the source of truth for accounts, playlists, likes, accepted listening events or durable recommendation records.

On the Upstash free tier, watch the command quota. BullMQ polls Redis frequently, and repeating jobs add more commands. Keep worker concurrency, polling settings and repeat intervals deliberately small, and verify Upstash's current limits before relying on the free tier.

### 9.2 Cache keys and starting TTLs

| Data | Key pattern | Initial TTL | Notes |
|---|---|---:|---|
| Trending page | `catalog:trending:v1:{region}:{cursor}` | 1–3 min | Refresh asynchronously |
| Search result | `catalog:search:v1:{queryHash}` | 30–90 sec | Normalize case/filters before hashing |
| Track metadata | `track:v1:{provider}:{providerTrackId}` | 6–24 hr | Do not include temporary stream URL. As built (2c): no Redis entry; track details are a Postgres primary-key lookup, see 8.1 |
| User recommendations | `recommendations:v1:{userId}` | 5–30 min | Invalidate/refresh after preference updates |
| AI intent output | `ai:intent:v1:{userScopedHash}` | 1–24 hr | User-scoped if prompt includes personal preferences |

These are starting values, not universal settings. Tune them from observed provider latency, data freshness requirements and cache hit ratio.

### 9.3 BullMQ queues

| Queue | Example jobs | Retry policy |
|---|---|---|
| `playback-event-jobs` | `process-playback-event` (job ID = event ID), `sweep-unprocessed-events` (repeating) | Bounded exponential backoff + jitter; processors idempotent in the database |
| `recommendation-jobs` | `refresh-user-recommendations`, `rebuild-candidate-list` | Bounded exponential backoff + jitter |
| `ai-jobs` | `parse-music-intent`, `explain-recommendations` | Small retry count; rate limit; no retry on invalid input |
| `maintenance-jobs` | `expire-stale-sessions`, `cleanup-ai-cache`, `compact-old-data` | Bounded retry; alert on repeated failure |
| `provider-sync-jobs` | `refresh-track-metadata` | Respect provider 429/Retry-After; bounded retries |

Use stable job IDs where possible, but still make processors idempotent. Configure job retention/removal policies to prevent unbounded Redis memory growth.

### 9.4 Failure behavior

- Redis cache unavailable: use a bounded database/provider fallback; do not create an unbounded retry storm.
- BullMQ unavailable when an event is accepted: the event is already committed in PostgreSQL; do not claim the job is queued, and let the sweeper enqueue it after Redis returns.
- Redis returns: the sweeper re-enqueues unprocessed events and eligible jobs resume.
- Add bounded connection timeouts and exponential backoff with jitter.

---

## 10. Playback event processing

This section replaces the earlier event-streaming design. Event flow, guarantees and rollout are defined here; the flow diagram is in Section 6.3.

### 10.1 Processing steps

1. The API inserts a `playbackEvents` row (with its idempotency key) and commits.
2. The API enqueues `process-playback-event` with job ID = event ID. A failed enqueue is logged and counted, not surfaced as an API error.
3. The processor runs one transaction: insert into `processedEvents` (`ON CONFLICT DO NOTHING`); if a row was inserted, update `dailyTrackStats` and preference signals atomically and set `playbackEvents.processedAt`.
4. If preference thresholds are crossed, the processor enqueues `refresh-user-recommendations`.
5. The `sweep-unprocessed-events` repeating job re-enqueues events with `processedAt IS NULL` older than a threshold.

### 10.2 Guarantees

- **At-least-once processing, exactly-once effects.** Jobs may run more than once; the `processedEvents` marker and atomic upserts ensure aggregates change once per event.
- **Order is not guaranteed.** Aggregates must be commutative (counters), or processors must tolerate out-of-order events.
- **Poison events.** After bounded retries a job fails visibly (failed-job set and alert). The `playbackEvents` row stays unprocessed, so the failure is also visible in the unprocessed-event backlog metric. The sweeper must cap total attempts per event or back off, to avoid an endless loop on a permanently bad event. Record the failure reason without storing secrets.
- **Event schema versioning.** Event types carry a version (for example `playback.completed.v1`). Processors handle supported versions or reject with an observable error.

### 10.3 Rollout

Implement and test with local Postgres and Redis in Docker. No separate broker is needed locally or in production.

---

## 11. AI and recommendation architecture

Gemini augments discovery; it does not determine whether a track exists or is playable.

### 11.1 Baseline recommendation pipeline (no Gemini required)

1. Read user preference signals from likes, completed plays, skips and selected genres/artists.
2. Generate candidates from provider trending tracks, related artists/genres, saved tracks and catalog metadata.
3. Filter unavailable/non-streamable tracks and previously dismissed tracks.
4. Score candidates with deterministic weighted ranking.
5. Persist a bounded recommendation set in PostgreSQL.
6. Cache the result in Redis.
7. Refresh asynchronously using BullMQ when preference thresholds are crossed or a scheduled refresh is due.

Example conceptual score:

`score = genreAffinity + artistAffinity + recencyBonus + popularitySignal - skipPenalty`

Weights must be calibrated from actual app behavior; the formula is a starting model, not an asserted optimal algorithm.

### 11.2 Gemini responsibilities

The exact Gemini model ID and its free-tier limits must be **confirmed in Google AI Studio before use**; keep the model ID in configuration (`GEMINI_MODEL`), never hard-coded.

- Convert a request such as “instrumental tracks for a late-night drive” into a constrained JSON object: mood, activity, genre, energy, language and optional tempo preference.
- Optionally explain why a set of existing recommended tracks matches a user's request.
- Never invent track IDs, artists, playback URLs, availability or licensing rights.
- Validate model output against a shared schema before using it.
- Apply per-user quotas, request timeouts, output limits and rate limiting.
- Cache only suitable outputs; do not share a personalized result across users accidentally.
- If Gemini fails or reaches quota, fall back to regular search and deterministic recommendations.

### 11.3 pgvector rollout

Do not make vector search a prerequisite for the first release. Add pgvector after the baseline recommendation system works and there is a meaningful metadata corpus. The local Docker image (`pgvector/pgvector:pg17`) already includes the extension, so local development can enable it when needed. Verify Neon's pgvector support when the time comes.

Possible embedding inputs:

- Track title, artist, genre and description metadata.
- User preference summary derived from permitted in-app signals.

Do not generate embeddings from copyrighted audio unless the application has explicit rights and a compliant audio processing pipeline. Use vector retrieval to find candidates, then filter and rank them using real catalog data and provider availability.

---

## 12. Security and privacy

- Authentication is **email + password**. Hash passwords with Argon2id.
- Use a **short-lived access token** and a **rotating refresh session**, both delivered in **HttpOnly, Secure, SameSite cookies**. Store only refresh-token hashes server-side. Never expose tokens to JavaScript or put them in `localStorage`.
- Because cookie authentication is used, protect all state-changing requests against CSRF (for example a double-submit token or a custom required header plus strict `Origin` checking), in addition to `SameSite`.
- Enforce resource ownership in SQL predicates: `WHERE ownerId = authenticatedUserId`.
- Validate all request bodies, query parameters, cursor values and third-party response payloads.
- Rate-limit authentication, search/provider calls, listening event ingestion and AI endpoints.
- Configure exact CORS origins (with credentials allowed only for the web origin). CORS is not an authentication mechanism.
- Store `DATABASE_URL`, `REDIS_URL`, `GEMINI_API_KEY` and server-only provider credentials only in server environment variables.
- A provider API key may be intentionally public only if the provider explicitly documents it as safe; never expose bearer tokens or credentials that grant account actions.
- Redact tokens, passwords, private prompts and sensitive payloads from logs.
- Define retention and deletion behavior for listening history, event data and user accounts.
- Do not add payment collection or sensitive user profiles unless the product requirements expand.

---

### 12.1 Authentication as built (slice 2b)

What the code does today, verified in real Chrome through the `/api` proxy (ADR-018).

| Piece | Behaviour |
|---|---|
| Password | Argon2id, 19 MiB, 2 passes, 1 thread. About 118 ms per login in a 0.25 CPU container. At most 2 hashes run at once. |
| Access token | HS256 JWT, 15 minutes, claims `sub` and `sid`. Cookie `souniqo_access`: HttpOnly, SameSite=Lax, Path `/`. |
| Refresh token | 256-bit random opaque value; only its SHA-256 is stored in `userSessions`. Cookie `souniqo_refresh`: HttpOnly, SameSite=Strict, Path `/api/v1/auth`, so only the auth endpoints ever receive it. |
| Cookie lifetime | **Both cookies last as long as the login (30 days).** The access cookie must outlive the token inside it: if the browser deleted it at expiry, the server would see "not logged in" instead of "expired" and the page could not renew quietly. Found by the browser run. |
| Production names | `__Host-souniqo_access` and `__Secure-souniqo_refresh`, plus `Secure`. |
| Rotation | Each refresh issues a new token in the same `familyId`. Replaying an old token after a 10 second grace revokes the whole family (theft detection). A replay inside the grace returns 409 `REFRESH_RETRY` (two tabs refreshing together). Concurrent refreshes have a single winner. |
| Every request | `AuthGuard` checks the session row, so logout and revocation take effect at once. Default-deny with `@Public()` on the few open routes. |
| CSRF | `OriginGuard`: any non-GET request must carry an `Origin` equal to `WEB_ORIGIN`. Together with SameSite this replaces a CSRF token. |
| Rate limits (in memory) | Per IP: login 10/min, register 5/10 min, refresh 30/min, everything else 120/min. Per account (hashed email): 10 per 15 min. `Retry-After` is sent. `TRUST_PROXY_HOPS` decides whether `X-Forwarded-For` is trusted (0 = never). Production refuses to start with limits off. |
| Responses | `{ data, meta: { requestId } }`; errors `{ error: { code, message, requestId, details? } }`. The user object is an allow-list: `id`, `email`, `displayName`. |
| Web client | One API client: single-flight session renewal on `ACCESS_TOKEN_EXPIRED`, one retry on `REFRESH_RETRY`, no loops, every answer validated with the shared Zod schemas. The renewal answer must be read to the end or its connection stays open. |
| Refresh secret | There is no `JWT_REFRESH_SECRET`: refresh tokens are opaque and looked up by hash, so only `JWT_ACCESS_SECRET` exists. |

The in-memory rate limiter is per process. It is correct while the API runs as one process (the e2-micro plan); moving to several instances needs a Redis-backed store.

---

## 13. Reliability and degradation behavior

| Failure | Required behavior |
|---|---|
| Audius search unavailable | Use cached page if valid; otherwise return clear upstream-unavailable response |
| Audius stream URL unavailable | Mark track unavailable and let user select another track; no endless retries |
| Gemini unavailable or rate-limited | Use deterministic recommendation/search fallback |
| Redis cache unavailable | Bounded PostgreSQL/provider fallback; avoid retry storm |
| Redis/BullMQ unavailable when an event arrives | Event is committed in PostgreSQL and the API returns success; the sweeper enqueues it when Redis returns |
| Worker crashes (or the shared process restarts) | Unfinished jobs are retried by BullMQ; anything missed is found by the sweeper via `processedAt IS NULL` |
| Duplicate job delivery | Processor deduplicates by `consumerName + eventId` in the same transaction as the side effects |
| Permanently failing event | Bounded retries, visible failed job and backlog metric; no endless loop |
| PostgreSQL unavailable | Return controlled 503 for data-dependent actions; never pretend a write succeeded |
| Slow third-party provider | Timeout, bounded retry, circuit breaker and cached fallback |
| VM memory pressure | Bounded concurrency and heap size; restart policy; health checks; see Section 14.4 |

Use circuit breakers/timeouts around Audius and Gemini. Retry only transient failures. Respect `Retry-After` when supplied. Do not retry invalid input, authorization failures or permanent 4xx errors indefinitely.

---

## 14. Deployment architecture

### 14.1 Logical deployment

```mermaid
flowchart TB
  USERS[Web users]
  USERS --> VERCEL[Vercel Project\napps/web - Next.js]
  USERS --> APIHOST[API domain / HTTPS edge]
  APIHOST --> VM[Google Cloud e2-micro VM\nNestJS API + worker in one process]
  VM --> NEON[(Neon PostgreSQL)]
  VM --> UPSTASH[(Upstash Redis + BullMQ)]
  VM --> AUDIUS[Audius API]
  VM --> GEMINI[Gemini API]
  USERS -. audio stream direct .-> CDN[Audius audio CDN]
```

### 14.2 Hosting responsibilities

| Component | Deployment | Notes |
|---|---|---|
| Next.js web | Vercel (Hobby), root `apps/web` | Hobby is for personal, non-commercial use. Separate Vercel project linked to the monorepo; use Turborepo-aware build commands |
| NestJS API + worker | Google Cloud Always Free e2-micro VM, one process | `RUN_WORKER=true` loads the processors inside the API process. Split into a second process later by setting `RUN_WORKER=false` on the API and running `apps/worker` |
| API fallback | Render free web service | Sleeps after about 15 minutes idle; Render has no free background-worker service, so the worker must stay inside the API process there too |
| PostgreSQL | Neon free tier | Pooled runtime connection; direct connection for migration tasks when needed |
| Redis | Upstash free tier | Shared by BullMQ and cache; separate key prefixes and retention policies; watch the command quota |
| Local development | Docker Compose | Postgres (`pgvector/pgvector:pg17`) and Redis |

### 14.3 Free-tier caveat

A zero-cost demo deployment may be possible within current platform quotas, but nothing here is **guaranteed to stay free forever** or to be production-grade. Verify each provider's current pricing and limits before deploying.

Google Cloud Always Free e2-micro, as understood on 2026-12-18 (verify on Google's official page at deploy time):

- 1 GB RAM and shared vCPUs; only in certain **US regions**.
- Needs a Google Cloud billing account (card). **Create a budget alert before creating anything**, and avoid chargeable extras such as reserved static IPs or large disks.
- Free outbound data transfer is small. JSON API traffic is light, but confirm the current allowance.
- Users in India should expect about 200 ms of extra latency per API call.
- The API must be served over **HTTPS** (a browser will not allow the HTTPS website to call a plain-HTTP API). This needs a domain name with a certificate, or an equivalent tunnel/proxy; confirm the approach at deploy time.
- You operate the server: OS updates, process supervision (restart on crash/reboot), logs, a swap file as a memory safety net.

Neon and Upstash free tiers have storage, compute and command limits. BullMQ's polling can consume the Upstash quota quickly; measure before relying on it.

If the VM proves too painful or too small, fall back to Render's free web service (accepting cold starts) or a low-cost always-on host. Any paid hosting must be approved explicitly (ADR-012).

### 14.4 Single-process mode on a small VM

- One Node process runs the HTTP API and the BullMQ processors (`RUN_WORKER=true`). Keep processor concurrency low.
- Set an explicit Node heap limit appropriate for 1 GB total RAM, add a swap file, and run under a process supervisor that restarts on crash and on reboot.
- Do not run Postgres, Redis or the web app on the VM. They live on Neon, Upstash and Vercel.
- Graceful shutdown must stop accepting HTTP requests, finish or release in-flight jobs, and close the DB and Redis connections.
- The same code must still be able to run as two processes; do not make the API depend on being in the same process as the worker.

### 14.5 Vercel monorepo configuration

Create a Vercel project for `apps/web`, set its root directory to `apps/web`, and configure the install/build pipeline to work with the repository-root pnpm lockfile and Turborepo. Confirm workspace dependencies are available to the build; if the configured root prevents package access, follow Vercel's monorepo configuration guidance rather than duplicating packages or lockfiles.

Vercel provides web deployment and CDN for the web project. The NestJS API is hosted elsewhere, so configure API ingress protection, TLS, rate limits and observability for the API host separately.

### 14.6 Cookies, domains and origins

Cookie authentication works smoothly only when the browser treats the website and the API as the **same site**. A site on `*.vercel.app` calling an API on a different domain makes the cookies third-party, and some browsers block those. Choose one of these before building login in Phase 2 and record the choice in an ADR:

1. **Same origin through the web app:** the web project proxies `/api/*` to the API host (for example with a Next.js rewrite), so the browser only talks to the web origin.
2. **Same site by domain:** serve web and API from subdomains of one domain you own (for example `app.example.com` and `api.example.com`) so `SameSite=Lax` cookies work.

Option 1 needs no custom domain for the first demo; option 2 needs a domain (a small yearly cost).

**Decision (2026-12-18): option 1** (ADR-014). The web app rewrites `/api/*` to the API host. In local development the rewrite targets `http://127.0.0.1:4000`. The traffic between the web host and the API host must still use TLS in production.

### 14.7 Environment separation

Use separate values for `development`, `preview/staging` and `production`:

- `DATABASE_URL` — pooled PostgreSQL runtime URL.
- `DIRECT_URL` — direct URL for migration tooling if needed.
- `REDIS_URL` — Upstash or local Redis.
- `RUN_WORKER` — `true` to load the BullMQ processors inside the API process; `false` when a separate worker process is used.
- `JWT_ACCESS_SECRET` — server-only access token secret (at least 32 characters; the app rejects the placeholder).
- `JWT_ACCESS_SECRET` is the only token secret: refresh tokens are opaque random values stored as hashes (see 12.1).
- `API_URL` — web server only: where `/api/*` is forwarded. `WEB_ORIGIN` — the exact website origin the API accepts. `TRUST_PROXY_HOPS`, `RATE_LIMIT_ENABLED` — see 12.1.
- `AUDIUS_API_KEY` — only in the location permitted by provider docs; centralize provider access.
- `AUDIUS_BEARER_TOKEN` — server-only if the integration actually requires it.
- `GEMINI_API_KEY` — server-only.
- `GEMINI_MODEL` — model ID, confirmed in Google AI Studio.
- `WEB_ORIGIN` — allowed web origin.
- `API_PUBLIC_URL` — canonical API base URL.
- `APP_ENV` and `LOG_LEVEL`.

`.env.example` contains names and placeholders only. Never commit real credentials or use `NEXT_PUBLIC_` for server secrets. Apps validate their environment at startup and refuse to run if a required value is missing.

---

## 15. Performance engineering and scale-out rules

### 15.1 API scaling

- Keep API instances stateless. Do not keep authoritative sessions or user state only in process memory.
- Add API instances behind a load balancer when CPU, memory, event-loop delay or p95/p99 latency shows pressure. On the initial VM, the first step is usually to split out the worker or move to a larger paid host, not to add replicas.
- Use identical auth signing configuration across instances.
- Use request IDs and structured logs across every instance.
- Apply per-route rate limits and bounded request payload sizes.

### 15.2 Worker scaling

- Run the worker in a separate process before adding more API replicas, if background work competes with request handling.
- Tune BullMQ concurrency based on job duration, database pool usage, Redis command usage and external API rate limits.
- Keep all processors idempotent and graceful-shutdown capable.

### 15.3 Database scaling

- Start with one PostgreSQL primary.
- Optimize query plans, indexes, pagination and connection pools before considering read replicas.
- Use precomputed aggregates for trending and recommendation pages.
- Add table partitioning only when table size and retention/query patterns justify the operational cost.
- Do not shard for the initial target.

### 15.4 Cache scaling

- Track hit/miss ratio, Redis command latency, memory, command count and eviction count.
- Use TTL jitter for hot keys where synchronized expiration could cause a stampede.
- Use stale-while-revalidate or a refresh lock for expensive hot keys.
- Keep private user data in user-scoped cache keys.

### 15.5 Audio delivery

- Report playback URL resolution latency separately from audio startup/buffering time.
- Audio startup depends on provider URL resolution, network quality, provider CDN, codec/player compatibility and client buffering.
- The app backend should not become an audio bandwidth bottleneck.

### Initial test targets

These values are targets for load-test evaluation, not guaranteed outcomes. API latency targets are measured **at or near the server**; add network latency for real users (about 200 ms extra from India to a US VM).

| Metric | Initial target |
|---|---:|
| Cached API read p95 (near server) | under 250 ms |
| DB-backed API read p95 (near server) | under 500 ms |
| API error rate under expected test load | under 1%, excluding intentional upstream failures |
| Normal queue age | under 30 seconds |
| Unprocessed-event backlog after recovery | drains to zero |
| Duplicate aggregate side effects in replay tests | zero |
| Cache hit ratio for intended hot endpoints | measure baseline, then improve |

If a target fails, inspect traces, SQL plans, cache behavior, connection pool and host metrics (especially memory on the VM) before adding infrastructure.

---

## 16. Observability and operations

Instrument:

**API:** request count, route, status, p50/p95/p99 latency, error rate, rate-limit count, event-loop delay.  
**PostgreSQL:** pool active/idle/waiting, query duration, slow query count, transaction failures, storage.  
**Redis/BullMQ:** memory, command count and latency, queue depth, oldest job age, completed/failed/retried jobs.  
**Event pipeline:** count and age of `playbackEvents` with `processedAt IS NULL`, sweeper re-enqueue count, failed event jobs.  
**Workers:** job duration, throughput, failure reason.  
**Host:** VM memory use and swap, CPU, process restarts.  
**Providers:** Audius request latency, 429/5xx/timeouts, stream resolution failure ratio, Gemini request latency/429/5xx.  
**Client:** playback start success and buffering/error rate where measurable.

Use structured JSON logs with `requestId`, route, status, duration and safe identifiers. Do not log secrets, tokens, passwords or unnecessary user prompts.

Provide:

- `GET /health/live` — process liveness only.
- `GET /health/ready` — readiness for dependencies required to serve core API traffic.
- Worker health/status through the same health endpoints when running in the shared process, or through host health checks or a private metrics endpoint when separate; do not expose internal diagnostics publicly without protection.

---

## 17. Implementation roadmap and approval gates

Claude Code must implement this project in small approved phases and must inspect the repository before changing files. Do not continue to the next phase without product-owner approval.

### Phase 0 — Repository discovery and architecture review — **Complete**

- The repository was empty; there was nothing to reuse or conflict with.
- Approved: file layout, Prisma as ORM, cookie-based email+password auth with Argon2id, and the Phase 1 slice below.

### Phase 1 — Monorepo foundation

- Configure pnpm Workspaces and Turborepo.
- Create `apps/web`, `apps/api` and `apps/worker` skeletons, plus `packages/config` and `packages/contracts`. Add other packages only when a feature first needs them.
- Add lint, typecheck, test and build tasks, runnable from the repository root (`dev`, `build`, `lint`, `typecheck`, `test`).
- Add `infra/compose.yaml` with local PostgreSQL (`pgvector/pgvector:pg17`) and Redis.
- Add API endpoints `GET /health/live` and `GET /health/ready`.
- Add startup environment validation and `.env.example`; add `.gitignore` so secrets can never be committed.
- Pin tool versions (Node engine range, pnpm, a TypeScript version that all tools support).

**Exit gate:** All three apps boot independently; `docker compose up` starts Postgres and Redis; root scripts run and pass; no credentials committed.

### Phase 2 — Core product vertical slice

- Implement account registration/login/session lifecycle (cookie based).
- Introduce `packages/database` with Prisma and the first migrations (users, sessions, tracks).
- Implement the Audius provider adapter.
- Implement search, track details and playback URL resolution.
- Build the web player UI and validate actual stream compatibility.
- Keep audio direct from provider to client.
- Decide and record the cookie/origin approach (Section 14.6).

**Exit gate:** An authenticated user can search, select and play an available track in the browser; the API does not proxy audio bytes.

### Phase 3 — Library and relational data — **Complete** (slices 3a to 3f; see ADR-021)

- Implement playlists, likes and saved tracks.
- Add schema constraints, migrations and ownership enforcement.
- Add paginated listening history.
- Add API/integration tests for cross-user access and concurrent playlist updates.

**Exit gate:** Data integrity and authorization tests pass.

### Phase 4 — Playback events and BullMQ

- Implement playback sessions and event ingestion with idempotency keys.
- Add `playbackEvents.processedAt`, `processedEvents` and the partial index.
- Add BullMQ for event processing (job ID = event ID), the unprocessed-event sweeper, and discrete jobs (recommendation refresh, provider metadata refresh, AI tasks, maintenance).
- Add retry/backoff, job retention and failed-job inspection.
- Implement `RUN_WORKER` so processors can run inside the API process or in `apps/worker`.
- Demonstrate retry, duplicate delivery, worker crash and Redis outage recovery tests.

**Exit gate:** API stays responsive; repeated requests and replayed jobs do not duplicate business side effects; events accepted during a Redis outage are processed after Redis returns; aggregates never double-count.

### Phase 5 — Recommendations, Gemini and pgvector

- Implement deterministic recommendations first.
- Confirm the Gemini model ID and free-tier limits in Google AI Studio; add intent parsing with strict schema validation and user quotas.
- Add fallback behavior when Gemini fails.
- Add pgvector only after a real metadata embedding corpus and query use case exist.

**Exit gate:** Normal search/recommendations work without Gemini; the model cannot fabricate playable catalog entries.

### Phase 6 — Deployment, observability and load tests

- Deploy Next.js to Vercel from the monorepo.
- Set up the Google Cloud e2-micro VM (budget alert first), HTTPS for the API, process supervision and swap; deploy the API with the worker in the same process. Fall back to Render's free web service if needed.
- Configure Neon and Upstash; re-check current free-tier limits.
- Add CI checks and deployment gates.
- Add k6 load tests for the expected traffic profile and the 1,000 virtual-user stress scenario, run from a location near the server and, separately, from a location representative of real users.
- Test Redis and provider failure, process crashes, memory pressure and DB pool pressure.
- Publish p50/p95/p99, error rate, queue lag, backlog and connection metrics.

**Exit gate:** A written performance report records environment, test scripts, actual results, bottlenecks, fixes and remaining limitations. Do not claim “supports 1,000 concurrent users” unless the relevant test passes on the deployed infrastructure.

---

## 18. Claude Code implementation contract

Use this as the working prompt, with this file at `docs/architecture/architectureBlueprint.md`.

```text
You are the implementation engineer for SOUNIQO. Read the complete file:
 docs/architecture/architectureBlueprint.md

The product owner uses Claude Code to implement the project and is learning system design,
backend architecture, SQL/query optimization, queues, APIs, distributed systems and app
performance. Explain material engineering decisions in clear language. Do not assume the
product owner will manually write code. This is a personal project, unrelated to any
employer; use only the personal GitHub identity configured in this repository.

TECH STACK (approved baseline):
- Next.js + TypeScript (App Router) for web; web only, no native app
- pnpm Workspaces + Turborepo monorepo
- NestJS + TypeScript backend
- Neon PostgreSQL + Prisma (pinned stable 7.x, CLI and client same version) + pgvector (later)
- Upstash Redis + BullMQ
- Gemini API (model ID confirmed in Google AI Studio before use)
- Audius API
- Vercel for web hosting
- Google Cloud e2-micro VM for API + worker in one process (Render free web service as fallback)
- Docker for local infrastructure (Postgres, Redis)
- GitHub for source control

MANDATORY ARCHITECTURE RULES:
1. One monorepo; apps/web, apps/api and apps/worker are separate workspaces.
2. Start with a modular monolith, not microservices.
3. API and worker share domain packages, database package, contracts and provider adapters.
   They may run in one process (RUN_WORKER=true) or two.
4. PostgreSQL is the source of truth.
5. Redis is cache and BullMQ coordination, not the only durable copy of business events.
6. Accepted playback events are written to PostgreSQL first (playbackEvents with an
   idempotency key). BullMQ jobs process them; a sweeper re-enqueues events whose
   processedAt is NULL. Do not introduce a streaming broker without a new ADR.
7. Event processors must be idempotent in the database (processedEvents) and tolerate
   duplicate delivery.
8. Do not proxy audio bytes through NestJS. The browser streams from the provider/CDN directly.
9. Audius-specific code stays behind a provider adapter and is normalized before reaching clients.
10. Gemini is optional and never blocks ordinary search or playback. It cannot invent track IDs,
    provider URLs, availability or licensing rights.
11. Keep all database, Redis, Gemini and server-only provider secrets out of the web bundle.
12. Auth tokens live only in HttpOnly cookies; protect state-changing requests against CSRF.
13. Do not introduce Kubernetes, sharding, microservices or read replicas without measured need.
14. Do not assume free-tier hosting is always-on, unlimited or permanent. Identify any paid
    requirement before enabling it.
15. Do not claim performance or scalability without load-test evidence.

CURRENT STATE: Phase 0 is complete and Phase 1 scope is approved (see Section 17). Do not
create files outside the approved Phase 1 scope. Do not commit or push until the product owner
has reviewed the changed files and test results.

IMPLEMENTATION BEHAVIOR:
- Work one approved phase at a time.
- Before a feature, explain request flow, data flow, SQL/query behavior, failure cases and
  architectural trade-offs.
- After implementation, report changed files, tests, actual test results and known limitations.
- For database performance work, show generated SQL and EXPLAIN ANALYZE where applicable.
- For queue work, demonstrate retry, duplicate delivery, worker crash and Redis-outage recovery tests.
- For performance work, use k6 and report actual p50/p95/p99, error rate, throughput, DB pool
  usage, queue lag and test environment.
- Never invent current service quotas. Verify official documentation before deployment decisions.
- Do not continue to the next phase without product-owner approval.
```

---

## 19. Architecture Decision Records (ADRs)

Create one short ADR per decision, recording context, options, decision, trade-offs and date.

| ADR | Decision | Status |
|---|---|---|
| ADR-001 | pnpm + Turborepo monorepo (one repository, `souniqo`) | Accepted |
| ADR-002 | Web-only product with a Next.js app. History: v2.0 planned a separate native app workspace; dropped on 2026-12-18. It can be added later as `apps/mobile` | Accepted |
| ADR-003 | NestJS modular monolith before microservices | Accepted |
| ADR-004 | PostgreSQL/Neon is the source of truth | Accepted |
| ADR-005 | Prisma is the ORM; CLI and client pinned to the same stable 7.x | Accepted |
| ADR-006 | Audius integration behind a provider adapter; audio direct to client | Accepted |
| ADR-007 | Redis/BullMQ for jobs and cache; no durable business data stored only in Redis | Accepted |
| ADR-008 | Durable `playbackEvents` in PostgreSQL + BullMQ processing + periodic sweeper. History: v2.0 used a transactional outbox and Kafka; both dropped on 2026-12-18 as unnecessary cost and complexity at this scale | Accepted |
| ADR-009 | Gemini is an optional discovery assistant, not the source of track truth | Accepted |
| ADR-010 | pgvector added only after baseline recommendations and data corpus exist | Accepted |
| ADR-011 | Scale based on measured load tests, not user-count assumptions | Accepted |
| ADR-012 | Hosting: web on Vercel Hobby; API + worker as one process on a Google Cloud e2-micro VM; Render free web service as fallback; any paid hosting needs explicit approval | Accepted |
| ADR-013 | Auth: email + password (Argon2id), short-lived access token + rotating refresh session in HttpOnly cookies, CSRF protection | Accepted |
| ADR-014 | Cookie/origin strategy: the Next.js web app proxies `/api/*` to the API host (rewrite), so the browser only talks to the web origin. No custom domain needed; no CORS in production. Decided 2026-12-18. | Accepted |
| ADR-015 | Database naming: tables and columns are camelCase (`userSessions.refreshTokenHash`), not snake_case; quote names in raw SQL. Decided 2026-12-18. | Accepted |
| ADR-016 | Web UI library: HeroUI v3, adopted after a time-boxed trial on 2026-12-18 (builds on Next 16, tokens bridged, ~100-line login form with no utility classes). Costs accepted: Tailwind v4 as a build dependency, a ~30-line token bridge, selective CSS imports (85 KB instead of 477 KB), `role="alert"` added by hand. Fallback if it hurts: React Aria Components with our own CSS. | Accepted |
| ADR-017 | Strict TypeScript standard: maximal compiler flags plus type-aware lint rules (no `any`, `!`, `as` in source; braces; explicit boolean checks), enforced in CI with `--deny-warnings`. Decided 2026-12-22. | Accepted |
| ADR-018 | Auth as built: Argon2id; 15-minute access JWT plus rotating opaque refresh token in HttpOnly cookies; both cookies live for the login lifetime so an expired access token is distinguishable from no login; Origin check instead of a CSRF token; in-memory rate limits (single API process). Details in 12.1. | Accepted |
| ADR-019 | Catalog as built: provider code lives inside the API (`musicProviders/`), not a new package; the play link is JSON `{ url, expiresAt }`, not a 302 redirect, so the web app controls retries and never navigates to a signed address; every catalog route needs a login; unplayable tracks are hidden; search pages are cached 60 s and kept 6 h as a stale fallback (not 24 h, to bound Redis memory); play links are never stored. Details in 8.1. Decided 2026-12-22. | Accepted |
| ADR-020 | Web app as built: the layout follows Apple Music's web player (sidebar, player along the top, covers and rows), with a warm-neutral palette and no brand colour; one `<audio>` in the root layout so music survives navigation; player and list loading are plain classes tested without a browser; search runs on Enter, not while typing; play links are asked for on demand and never stored. Details in 4.1.1. Decided 2026-12-22. | Accepted |
| ADR-021 | Library as built: playlists are private only (no visibility column); "recently played" is one row per song with a play count, not a log (the log is Phase 4); a song appears once per playlist; limits of 100 playlists, 1,000 songs per playlist and pages of 50 live in `packages/contracts`; reordering is a position endpoint under a row lock with a deferrable unique `(playlistId, position)`, not a whole-list reorder; times that page lists are `timestamptz(3)` so a JavaScript cursor cannot skip rows; another person's playlist is a plain 404; the website keeps likes and playlists in plain classes (`LikeStates`, `PlaylistsStore`) and applies changes at once, rolling back with a notice when the server refuses; a play is reported once when a song starts, never on resume or retry, and a failure never interrupts the music. Details in 4.1.2 and 8.2. Decided 2026-12-23. | Accepted |

---

## 20. Acceptance checklist

### Architecture and repository
- [ ] One GitHub repository contains all apps and packages.
- [ ] pnpm workspaces and Turborepo commands work from repository root.
- [ ] Web, API and worker can be run/build/tested independently.
- [ ] Shared contracts are used by web and API.
- [ ] Commits in this repository use the personal identity.

### Product and data
- [ ] User authentication and refresh-session lifecycle are secure (HttpOnly cookies, CSRF protection).
- [ ] Playlist/like/history queries enforce authenticated ownership.
- [ ] Lists use bounded pagination.
- [ ] Database migrations and constraints are committed.
- [ ] Query plans and slow endpoints can be inspected.

### Playback and provider
- [ ] Provider responses are normalized.
- [ ] API resolves playable URL without streaming audio bytes itself.
- [ ] Temporary stream URLs are not treated as permanent track identifiers.
- [ ] Unavailable/region-restricted tracks fail gracefully.
- [ ] Music catalog and track-level rights/terms are reviewed before public launch.

### Events and background jobs
- [ ] Event ingestion requires an idempotency key and inserts `playbackEvents` durably before enqueuing.
- [ ] BullMQ is used for event processing, retryable/scheduled jobs and the sweeper.
- [ ] Processors are idempotent (`processedEvents`) and handle duplicate delivery.
- [ ] Events accepted while Redis is down are processed after Redis returns (sweeper).
- [ ] Retry, poison-event handling, worker crash and graceful shutdown behaviors are tested.
- [ ] `RUN_WORKER` works in both single-process and split modes.

### AI and resilience
- [ ] Gemini keys are server-only and the model ID is confirmed and configured.
- [ ] Model output is schema-validated.
- [ ] Gemini failure does not break normal search/playback.
- [ ] LLM cannot create fictional tracks or stream URLs.
- [ ] Redis failure has bounded fallback behavior.

### Deployment and measurement
- [ ] Web deployment uses `apps/web` from the monorepo.
- [ ] API (with worker) deploys as a supervised process on the VM, with HTTPS and a budget alert in place.
- [x] The cookie/origin approach (ADR-014) is implemented and tested in real browsers (2026-12-22, Chrome via the Next.js proxy).
- [ ] No secrets are committed or bundled into the web app.
- [ ] Free-tier limitations and any cost risks are documented.
- [ ] Load tests report actual p50/p95/p99 and error rates, with the test location noted.
- [ ] “1,000 users” capacity claim is tied to a defined concurrency test and a recorded environment.

---

## 21. Official documentation references

Use official documentation as the authoritative source for installation, API details and current service limits. Verify pricing and plan limits again at deployment time.

- Next.js App Router: https://nextjs.org/docs/app
- Next.js Server and Client Components: https://nextjs.org/docs/app/getting-started/server-and-client-components
- Turborepo on Vercel: https://vercel.com/docs/monorepos/turborepo
- Vercel monorepos: https://vercel.com/docs/monorepos
- NestJS queues: https://docs.nestjs.com/techniques/queues
- BullMQ with NestJS: https://docs.bullmq.io/guide/nestjs/
- Prisma documentation: https://www.prisma.io/docs
- Neon connection pooling: https://neon.com/docs/connect/connection-pooling
- Upstash Redis pricing/limits: https://upstash.com/docs/redis/overall/billing
- Google Cloud free features (Always Free e2-micro): https://docs.cloud.google.com/free
- Render free plan limitations (fallback): https://render.com/docs/free
- Gemini API: https://ai.google.dev/gemini-api/docs
- Audius API: https://docs.audius.co/api/
- Audius JavaScript SDK: https://docs.audius.co/sdk/

---

## Final implementation rule

**The blueprint is an architecture target, not permission to build everything at once.** Claude Code must inspect the current repository, explain gaps, propose the smallest safe phase, obtain approval and then implement one phase at a time. The product owner approves architecture and learns from the system's measured behavior; Claude Code performs the coding and testing.
