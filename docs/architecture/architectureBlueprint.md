# SOUNIQO — System Architecture & Engineering Blueprint

**Version:** 3.0  
**Status:** Approved architecture baseline. Phases 0 to 5 are built (sections marked "as built" describe the code); Phase 6 (deployment) is in progress.  
**Primary audience:** Claude Code implementation agent and product owner  
**Product:** Web-based, AI-assisted music discovery and streaming application  
**Repository strategy:** One TypeScript monorepo (`souniqo`, personal GitHub account)  

---

## Revision notes (3.0 vs 2.0)

This document supersedes version 2.0 (written under the earlier working name SonicFlow). The product owner made these decisions on 2026-12-18:

1. **Web only.** The native app (`apps/mobile`, React Native, Expo, Expo build services, secure-storage token handling and the native audio adapter) is removed from scope. Authentication is cookie based. A PWA ("Add to Home Screen") is possible later, and a native app could be added later as `apps/mobile` without restructuring the monorepo.
2. **No Kafka.** Kafka, topics, consumer groups and the transactional outbox table are removed. Durable playback events live in PostgreSQL (`playbackEvents`), were first planned to be processed by BullMQ jobs with a sweeper (item 8 replaces that). Old Phase 5 (Kafka) is deleted, so old Phase 6 is now Phase 5 and old Phase 7 is now Phase 6.
3. **Approved decisions.** Prisma is the approved ORM (ADR-005 is Accepted). Authentication is email + password (Argon2id) with short-lived access tokens and rotating refresh sessions delivered in HttpOnly cookies.
4. **Hosting.** Web on Vercel (Hobby plan, personal non-commercial use). API and worker run as **one process** on a Google Cloud Always Free e2-micro VM, with a flag to split the worker out later. Render's free web service is the fallback. *(The API part is replaced by item 11.)*
5. **Phase 1 scope narrowed.** Only `apps/web`, `apps/api`, `apps/worker`, `packages/config` and `packages/contracts` are created at first. Other packages are added when a feature first needs them.
6. **Capacity section made honest** about a single small VM and added latency from India.
7. **Gemini model ID** is no longer hard-coded; it must be confirmed in Google AI Studio before use.
8. **Phase 4 without BullMQ (2026-12-24, ADR-022).** A playback event is written to PostgreSQL together with its counters in one transaction, so nothing is left to "process" later. There is no `processedEvents` table, sweeper, queue or playback-session table. Whether a job runner is needed at all is decided in Phase 5.
9. **Docker is for local development only (2026-12-24, ADR-023).** The API is deployed as plain Node under systemd. There is no Dockerfile. *(The systemd part is replaced by item 11.)*
10. **Phase 5 simplified (2027-01-01, ADR-024, ADR-025).** No job runner, no `recommendationItems` or `aiUsage` table, no pgvector yet, and no AI-written explanations. Recommendations are worked out on request and cached; Gemini only turns a sentence into searches.
11. **API on Vercel instead of a VM (2027-01-01, ADR-027).** The website and the API are one Vercel project in Singapore. There is no server to look after. This replaces the Google Cloud plan in items 4 and 9.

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
| Cache | **Redis on Upstash** | Cache and the catalog's short-lived data. There is no job runner: nothing needs one (ADR-022, ADR-024) |
| AI | **Gemini API** | Turns a sentence into music searches (`gemini-3.1-flash-lite` by default, set by `GEMINI_MODEL`; ADR-025) |
| Music catalog/stream | **Audius API** | Search, track metadata, and available playable streams |
| Web hosting | **Vercel (Hobby)** | Next.js hosting, CDN and CI/CD for personal, non-commercial use |
| API hosting | **Vercel** (same project as the website, Vercel Services) | NestJS API as one function; Render free web service is the fallback (ADR-027) |
| Local infrastructure | **Docker Compose** (development only) | Postgres and Redis on a developer's machine. Production does not use Docker; there is no Dockerfile (ADR-023) |
| Source control | **GitHub** | Single source repository, pull requests and CI |
| Load testing | **k6** | Concurrency, latency and throughput experiments |

### Architecture principles

1. Start as a **modular monolith**, not a collection of microservices.
2. Keep the web app, API and worker in one monorepo, but make them independently runnable. The API and worker may run in a single process on small hosting and be split later.
3. The API and worker share domain logic; do not duplicate business rules.
4. PostgreSQL is the source of truth. Redis is an acceleration and job-coordination layer, not the only copy of important business data.
5. Durable events (playback events) are written to PostgreSQL, with the counters they feed, in one transaction. Redis is never in that path, so a Redis outage cannot lose or block an accepted event (ADR-022).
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
| Initial deployment | Website and API on Vercel's free plan, which starts and stops copies of the API as needed | Add capacity only after measurements |

These are **test goals and planning assumptions**, not a throughput guarantee. The planned host is a free plan with a monthly CPU allowance, so sustained capacity may be well below the profile above. Actual capacity depends on API implementation, database query plans, memory pressure, Neon and Upstash limits, provider rate limits, network conditions and workload mix.

Latency note: the 250 ms p95 targets in Section 15 describe the API itself, **measured close to it**. The API, Neon and Upstash are all planned for Singapore, so users in India pay one network round trip to Singapore on top. Measure both separately and report both. Audio is unaffected because it streams directly from the provider/CDN.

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
    PLAYBACK[Play Links]
    LISTEN[Playback Events]
    RECO[Recommendation Service]
    AI[Gemini Integration]
  end

  subgraph DATA[Data and coordination]
    PG[(Neon PostgreSQL)]
    VEC[(pgvector extension)]
    REDIS[(Upstash Redis)]
  end

  subgraph WORKER["Worker skeleton today, jobs planned for Phase 5 only if needed"]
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
- `apps/worker` is a separately runnable process from the same monorepo. **Today it is a skeleton:** it boots, checks that Redis answers and shuts down cleanly, and runs no jobs. If a later phase adds background jobs, they may also be loaded inside the API process (a `RUN_WORKER` flag; **not built yet**), because a small free host cannot run two processes comfortably.
- There is no job queue today. Playback events go straight to PostgreSQL with their counters (ADR-022). Recommendations and AI search run inside the request (ADR-024, ADR-025).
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
│   ├── jobs/                        # (later, only if a later phase adds jobs) processors shared by api and worker
│   └── shared/                      # (later) Small cross-platform utilities only
│
├── infra/
│   ├── compose.yaml                 # (P1) Local PostgreSQL (pgvector image) and Redis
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
| `packages/jobs` *(later, only if a later phase adds jobs)* | Job definitions and processors used by both the API process and `apps/worker` | Controllers, UI |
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
| Recording plays | `PlayerController` decides when a song has started (the first `playing` event after the person, Next, Previous or the end of the last song started it). Resume, a restart after an expired link and audio-error recovery do not count. Reporting is described in 4.1.3; a failure while reporting is swallowed and never interrupts the music. |
| Lists | `TrackListLoader` and `useTrackList` are generic over the item, so search, Liked Songs, Recently Played and a playlist share one loader and one view (`TrackListView`: loading shapes, reason with "Try again", empty message, rows, "Load more"). The loader can edit what is on screen (`edit`) and start again (`reload`). |
| Playlist page | Moves and removes change the screen first (`moveItem`, `removeItem`, pure functions), then call the API; if it fails, a notice appears and the list reloads to match the server. Play and Shuffle use only songs that can still be played. |
| Menus and dialogs | HeroUI `Dropdown` (with a submenu for Add to playlist), `Modal` for the name, `AlertDialog` for delete, `Toast` for notices. The name is checked with the same schema as the API before it is sent. |
| Phones | The sidebar's Library section is hidden; Library becomes a third tab in the bottom bar and opens `/library`. Rows show only the cover, title, heart and "…". |

#### 4.1.3 Playback events on the website (slice 4c)

What the code does today, verified in real Chrome against the real API and Audius (24 checks, ADR-022). The pieces are plain classes tested in Node with fakes, like the rest of the player.

| Piece | Behaviour |
|---|---|
| `ListenTracker` | Measures how long a song was really heard. Its clock runs only while the audio is playing: pause, buffering (`waiting`) and an audio error stop it. Seeking does not matter, because it measures time and not position. A backwards clock never subtracts, and one listen is capped at the song's length plus a 60-second margin. |
| How a listen ends | `completed` when the song finishes. `skipped` for Next, Previous or choosing another song. `stopped` for Stop, logout, closing the tab, or a song that broke midway. A song skipped before it ever played sends nothing. Pressing play on the last song after it finished is a new listen. |
| `PlaybackReporter` and `Outbox` | Every event is first saved in the browser (`localStorage`, key `souniqo.playbackOutbox.v1`), then sent one at a time in order. The outbox holds at most 200 events from the last 7 days; every change re-reads the stored copy, so two tabs do not erase each other's events; if the browser blocks storage it works from memory. Each event carries the id of the account that was logged in. |
| Retry rules | No answer (offline, server down): retry after 1 s, doubling up to 60 s, and the event stays saved. 429: wait as long as `retryAfter` says (at most a minute, never less than the usual wait). 400 or 404 (the server will never accept it): drop the event so it cannot block the rest. 401 or 403: hold everything until a login or a manual `flush()`. 500: drop the event after 5 tries. The browser coming back online triggers `flush()`. |
| Whose events | Another person logging in on the same browser never sends the first person's events; they wait, still labelled, until their owner logs in again. Logout ends the current listen as `stopped` first. |
| Ids | Each event gets a UUID made in the browser (`randomUuid`; on a page that is not a secure context it builds a v4 UUID from `getRandomValues`). The same id is what makes a retry safe. |
| Wiring | `PlayerProvider` builds the player and reporter, calls `endCurrentListen()` on `pagehide`, and moves the reporter to the new user (or none) when login changes. |

**Known limits.** On `pagehide` the end event is saved in the outbox and a normal send is attempted, with no `keepalive` guarantee; it is sent on the next visit if that fails. A phone that kills a hidden tab without a `pagehide` loses the end of that listen (the play itself still counts, only its listened time is missing). A page restored from the browser's back-forward cache while audio continues has already ended its listen, so the rest of it is not recorded. The wiring in `PlayerProvider` has no unit test (the web tests here render statically); the Chrome run covers it.

### 4.2 NestJS API

The API is stateless and responsible for:

- Authentication and authorization.
- Validating input and response contracts.
- Enforcing playlist/session/user ownership.
- Applying business rules.
- Reading/writing PostgreSQL through domain/repository boundaries.
- Reading/writing cache keys.
- Resolving provider stream URLs.
- Recording playback events durably, with their counters, in one transaction (6.3, 8.3).
- Returning request IDs and consistent errors.

### 4.3 Worker

`apps/worker` is a separate entry point in the monorepo. **Today it is a skeleton (slice 1):** it boots, pings Redis and shuts down cleanly. It runs no queue and no job, because playback events need no background step (ADR-022).

Phase 5 decided that nothing needs a runner yet (ADR-024). If a job ever does, the choice is made then and gets its own ADR. The API must keep serving normal read and playback requests when the worker is down or Redis is unavailable.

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
| `PlaybackModule` | Playback events (as built, 4b): validation, idempotent durable insert, recently-played and daily counters in one transaction. Play links come from `CatalogModule` (2c) | `playbackEvents`, `userTrackPlays`, `dailyTrackStats` |
| `RecommendationModule` | Taste, candidates, ranking and cache (as built, 5a) | `userTrackLikes`, `playlistTracks`, `playbackEvents`, Redis |
| `AiSearchModule` | Sentence to searches, daily limits, saved answers and the fallback (as built, 5c) | `GeminiInterpreter`, `CatalogModule`, Redis |
| `HealthModule` | Liveness/readiness endpoints | dependency health checks |

### Module dependency direction

```mermaid
flowchart TD
  HTTP[HTTP Controllers / Guards] --> USECASES[Domain Use Cases]
  USECASES --> REPO[Repository Interfaces]
  USECASES --> MUSIC[Music Provider Interface]
  REPO --> DB[PostgreSQL / Prisma implementation]
  MUSIC --> AUD[Audius Adapter]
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

### 6.3 Listening events (as built, slices 4a to 4c)

The player reports two kinds of event: `started` (a song began playing) and `ended` (a listen finished, with its outcome and how many milliseconds were really heard). There are no progress events. A play counts at the start (ADR-022).

```mermaid
flowchart TD
  A[Player: a song starts, or a listen ends] --> B[PlaybackReporter saves the event in the browser outbox first]
  B --> C[POST /v1/playback/events\none event, with an id made in the browser]
  C --> D[Logged in? Shape valid? Time window ok? Song known?]
  D -- No --> X[401 / 400 / 404]
  D -- Yes --> E[One database transaction]
  E --> F[Insert into playbackEvents\nON CONFLICT userId,id DO NOTHING]
  F --> G{New row?}
  G -- No --> H[200 duplicate: true\nnothing else changes]
  G -- Yes --> I[started: upsert userTrackPlays\nevery event: upsert dailyTrackStats]
  I --> J[201 Created]
  H --> K[Browser removes the event from the outbox]
  J --> K
```

#### Durability and idempotency requirements

- **One transaction, no queue.** The event row and the counters it feeds are written together. If anything fails, none of it is written and the browser tries again later. There is nothing left "unprocessed", so no sweeper and no `processedEvents` table.
- **Idempotent by the event's own id.** The browser makes a UUID per event. The primary key is `(userId, id)`; the insert uses `ON CONFLICT DO NOTHING`, and the counters change **only if a row was really inserted**. Sending the same event twice, from a retry or two tabs, changes nothing the second time and answers 200 `{ duplicate: true }`.
- **Fixed lock order:** the event row, then `userTrackPlays`, then `dailyTrackStats`, so two transactions cannot deadlock.
- **Redis is never touched.** A Redis outage has no effect on events.
- **The browser is the safety net.** Unsent events wait in a localStorage outbox (200 events, 7 days) and are retried (4.1.3). The server's time window (at most 5 minutes in the future, at most 7 days old) matches the outbox's 7 days.

#### Where each tool fits

| PostgreSQL | Browser outbox |
|---|---|
| Durable record of every accepted event (`playbackEvents`) | Holds events until the server confirms them |
| Counters that change only for a new event (`userTrackPlays`, `dailyTrackStats`) | Retry, backoff and the rule for each failure |
| The primary key that makes a repeat harmless | Ownership: an event is sent only by the account that made it |

Do not put every API request into a queue. If measured load later shows the two counter upserts are a bottleneck (see 10.3), revisit the decision with a new ADR; a streaming broker is not part of the current scope.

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
| `userTrackPlays` | `userId`, `trackId`, `lastPlayedAt`, `playCount` | Composite primary key `(userId, trackId)`: one row per song, updated in place by an atomic upsert (count + 1, the time never moves back). This is "Recently played". A `started` event updates it inside the same transaction that stores the event (ADR-022); the full log is `playbackEvents` |
| `playbackEvents` | Primary key `(userId, id)`; `trackId`, `type` (`started` or `ended`), `outcome` and `listenedMs` (only on `ended`), `occurredAt`, `receivedAt` | `id` is made in the browser, so a repeat cannot insert twice. Enums `playbackEventType` and `playbackOutcome`; a CHECK (`playbackEvents_shape_check`) says an `ended` event has an outcome and a listened time and a `started` event has neither. `timestamptz(3)`. Index `(userId, occurredAt DESC)`. The user is deleted with CASCADE; a song that has events cannot be deleted (RESTRICT) |
| `dailyTrackStats` | Primary key `(trackId, statDate)`; `playCount`, `completionCount`, `skipCount`, `listenedMs` (BIGINT) | One row per song per UTC day, changed by an atomic upsert in the same transaction as the event. A CHECK (`dailyTrackStats_counts_check`) keeps counts from going negative. Index `(statDate, playCount DESC)` for trending. Derived data: the track FK is CASCADE |
| `userPreferences` | `userId`, `preferredGenres`, `preferredArtists`, `updatedAt` | Initial preference signals; JSONB acceptable until query patterns justify normalization |
| `recommendationItems` (**not built**, ADR-024) | `userId`, `trackId`, `score`, `reasonCode`, `source`, `generatedAt`, `expiresAt` | Index `(userId, generatedAt DESC)`; do not store only opaque AI prose |
| `trackEmbeddings` (**not built**) | `trackId`, `embedding`, `model`, `generatedAt` | Optional pgvector table; only metadata-derived embeddings unless rights permit more |
| `aiUsage` (**not built**: daily counters live in Redis, ADR-025) | `id`, `userId`, `task`, `model`, `createdAt`, `status`, `tokenCount` | Rate/cost accounting and abuse monitoring; record only required metadata |

### 7.3 Indexing baseline

- Unique index on `users(emailNormalized)`.
- Unique `(provider, providerTrackId)` on `tracks`.
- `playlists(ownerId, updatedAt DESC)`.
- `playlistTracks(playlistId, position)`.
- `userTrackLikes(userId, createdAt DESC)`.
- `playbackEvents(userId, occurredAt DESC)`; its primary key `(userId, id)` is the idempotency rule.
- `dailyTrackStats(statDate, playCount DESC)` if used by trending queries.

Indexes must be justified by real query predicates, joins or sorts. Every index has write and storage cost. Use `EXPLAIN (ANALYZE, BUFFERS)` on representative queries before/after adding indexes.

### 7.4 Database rules

- Use a pooled Neon connection string for runtime traffic. Use a direct connection where migration tooling or session-level features require it.
- Keep pool sizes bounded. Calculate total possible connections as `API processes × per-process pool + separate worker processes × per-process pool`. With the single-process deployment there is one pool.
- Use transactions for playlist reorder, session refresh rotation, and recording a playback event (the event, the recently-played row and the daily counters together).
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
| `GET` | `/v1/tracks/mood` | 20 popular songs with a mood (built, 5e; see 11.2.1) |
| `GET` | `/v1/tracks/:trackId` | Track details (built, 2c) |
| `GET` | `/v1/tracks/:trackId/stream` | A fresh play link `{ url, expiresAt }` as JSON, never stored (built, 2c; replaces the "resolve a URL" step until playback sessions arrive in Phase 4) |
| `POST` | `/v1/playback/events` | Report a song started or a listen ended (built, 4b; see 8.3). There are no playback sessions (ADR-022) |
| `GET` | `/v1/me/history?cursor=` | Recently played, one row per song (built, 3b). Plays are recorded by `POST /v1/playback/events` (4b) |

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
| Limits | Per IP: search and trending 30/min, track and play link 60/min. Per user: 120 searches an hour (the IP limiter runs before login is checked, so it cannot see the user). The search limits are counted in Redis for all copies of the API, the others in memory (12.1). |
| Errors | 400 `VALIDATION_ERROR` (with the field), 401, 404 `NOT_FOUND`, 410 `TRACK_UNAVAILABLE`, 429 `RATE_LIMITED`, 502 `UPSTREAM_UNAVAILABLE`, 503 `SERVICE_UNAVAILABLE`. |

Redis memory is the one risk to watch: every distinct search is an entry kept for 6 hours. The per-user limit bounds one account; on Upstash also turn Eviction on.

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
| History | A `started` playback event updates it with one atomic upsert: the count goes up by one and `lastPlayedAt` never moves back. (The earlier `POST /v1/me/history` was removed in 4c.) |
| Rate limits | Per IP, in memory like the others: like and unlike 60 a minute, playlist changes 60 a minute. (Plays are recorded by `POST /v1/playback/events`, 8.3.) |
| Errors | 400 `VALIDATION_ERROR`, 401, 404 `NOT_FOUND`, 409 `LIMIT_REACHED`, 429 `RATE_LIMITED`, 503 `SERVICE_UNAVAILABLE`. |

### 8.3 Playback events as built (slices 4a to 4c)

What the code does today, verified by API tests against real Postgres and Redis, a real run through the web proxy with a real Audius song, and in real Chrome (ADR-022).

| Piece | Behaviour |
|---|---|
| Where it lives | `apps/api/src/playback/` (controller, service, store with the SQL, and pure rules in `playbackEvent.ts`). Shapes and limits are in `packages/contracts/src/playback.ts`, shared with the website. |
| Request | `POST /v1/playback/events`, login required, one event per call. `started { eventId, trackId, occurredAt }` or `ended { eventId, trackId, occurredAt, outcome: completed \| skipped \| stopped, listenedMs }`. The shapes are strict: an unknown field is a 400. |
| Answers | 201 new event. 200 `{ duplicate: true }` already received. 400 `VALIDATION_ERROR`. 401. 404 unknown song. 429 `RATE_LIMITED`. 503 `SERVICE_UNAVAILABLE`. |
| Time rules | `occurredAt` at most 5 minutes in the future and at most 7 days old. `listenedMs` at most the song's length plus 60 seconds (the shape itself allows at most 24 hours). |
| One transaction | Insert the event (`ON CONFLICT ("userId","id") DO NOTHING`). Only if it was new: upsert `userTrackPlays` (for `started`; the count goes up by one and the time uses `GREATEST`, so it never moves back; shared with the library through `recordPlayRow`) and upsert `dailyTrackStats` for the UTC date of `occurredAt` (plays on `started`; completions, skips and listened time on `ended`). |
| Ownership | The user id comes from the login, never from the body. A repeat of another person's event id is a different row, because the key includes the user. |
| Rate limit | 300 a minute per IP, in memory like the others. |
| Redis | Not used. |

### Recommendations and AI

What the code does today (ADR-024, ADR-025).

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/v1/me/recommendations` | `{ basis, tracks }`: up to 20 songs with a `reason` each. `basis` is `taste`, or `trending` for someone we do not know yet. 30 a minute per IP |
| `POST` | `/v1/ai/music-search` | Body `{ text }` (at most 200 characters). Answers `{ source: 'ai', searches, mood, tracks }`, or `{ source: 'normalSearch', reason, tracks }` with reason `personalLimit`, `appLimit`, `unavailable` or `notMusic`. Always 200 unless Audius fails (502). 10 a minute per IP, and counted in the same per-person search limit as normal search |

`/v1/ai/recommendations/explain` is not built: the scoring already knows each reason.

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
- Operations where duplicate execution has side effects must be safe to repeat. Playback events are idempotent by an id the browser puts in the body (8.3), not by an `Idempotency-Key` header.
- Enforce ownership through authenticated identity in database predicates, not a user ID trusted from the request body.
- Set request timeout budgets for external providers and AI calls.
- Include `requestId` in logs and error responses.

---

## 9. Redis design (and background jobs)

### 9.1 Redis usage

Redis is used for:

- Cache-aside reads for track metadata, search, trending and recommendation results.
- Short-lived locks for expensive refreshes where needed.
- Rate-limit counters for login, register, search and AI search (12.1).
- Job state, only if a later phase adopts a Redis-based job runner.

Redis is **not** the source of truth for accounts, playlists, likes, accepted listening events or durable recommendation records.

On the Upstash free tier, watch the command quota and verify Upstash's current limits before relying on it. A queue library that polls Redis would add commands, which is one reason to ask first whether a job runner is needed at all. Turn **Eviction** on so a full database drops old entries instead of refusing writes. (Upstash has one on/off switch, not a choice of policies.)

### 9.2 Cache keys and starting TTLs

| Data | Key pattern | Initial TTL | Notes |
|---|---|---:|---|
| Trending page | `catalog:trending:v1:{region}:{cursor}` | 1–3 min | Refresh asynchronously |
| Search result | `catalog:search:v1:{queryHash}` | 30–90 sec | Normalize case/filters before hashing |
| Track metadata | `track:v1:{provider}:{providerTrackId}` | 6–24 hr | Do not include temporary stream URL. As built (2c): no Redis entry; track details are a Postgres primary-key lookup, see 8.1 |
| User recommendations | `recommendations:v1:{userId}` | 5–30 min | Invalidate/refresh after preference updates |
| AI intent output | `ai:intent:v1:{userScopedHash}` | 1–24 hr | User-scoped if prompt includes personal preferences |

These are starting values, not universal settings. Tune them from observed provider latency, data freshness requirements and cache hit ratio.

### 9.3 Background jobs (none; decided in Phase 5)

Phase 4 needs no background job (ADR-022). Phase 5 needed none either: recommendations take about two seconds the first time and are then cached, and an AI search is one short call (ADR-024). The rule for later: a job gets a queue only if it cannot run inside the request that causes it and a plain timer in the API process is not enough. A candidate list, not a design:

| Possible job | Why it might need a runner | Retry policy if built |
|---|---|---|
| `refresh-user-recommendations` | Ranking can take time and should not block a request | Bounded exponential backoff with jitter |
| `parse-music-intent`, `explain-recommendations` (Gemini) | Slow and rate-limited | Small retry count; no retry on invalid input |
| `refresh-track-metadata` | Must respect Audius 429 and `Retry-After` | Bounded retries |
| Maintenance (cleanup, compaction) | Scheduled, not request-driven | Bounded retry; alert on repeated failure |

Whatever is chosen: keep processors idempotent in the database, set retention so Redis memory cannot grow without bound, and record the choice as an ADR.

### 9.4 Failure behavior

- Redis cache unavailable: use a bounded database/provider fallback; do not create an unbounded retry storm. The catalog already behaves this way.
- Playback events are not affected by Redis at all (6.3).

---

## 10. Playback event processing (as built)

This section replaces the earlier BullMQ design (ADR-022). The flow diagram is in 6.3; the API is in 8.3.

### 10.1 Processing steps

1. The browser sends one event (`started` or `ended`) with an id it made.
2. The API checks login, shape, time window, that the song exists, and (for `ended`) that `listenedMs` fits the song.
3. One transaction: insert the event with `ON CONFLICT DO NOTHING`; if a row was inserted, upsert `userTrackPlays` (for `started`) and `dailyTrackStats`, in that lock order.
4. The API answers 201, or 200 `{ duplicate: true }` when nothing was inserted.
5. The browser deletes the event from its outbox on any answer that settles it.

### 10.2 Guarantees

- **Exactly-once effects, even with retries.** The event's primary key decides whether the counters change. Tested at three levels: database constraints (integration), API (e2e, including two requests at once) and real Chrome.
- **A failed write changes nothing.** The event and the counters are one transaction, so a half-recorded play is impossible.
- **No ordering needed.** The counters are sums, so events may arrive in any order, and `userTrackPlays.lastPlayedAt` never moves back.
- **A bad event cannot jam anything.** The server answers it with a 4xx and the browser drops it; a server error is retried a bounded number of times.
- **An event can be lost only if the browser loses it** (storage cleared, a hidden tab killed on a phone, 7 days offline). That is accepted for listening statistics, and it is why the outbox exists.

### 10.3 Limits and when to revisit

- Every event takes a row lock on that song's daily row until commit, so many simultaneous plays of one hit song queue up behind each other. This has **not** been load-tested; measure it in Phase 6. If it shows, options are batching the counters or moving them to a job (a new ADR).
- `playbackEvents` grows by two rows per listen. Retention or partitioning is not needed yet; decide from real size.
- Listened time is reported by the browser, so it can be forged. The server only bounds it (the song's length plus 60 seconds). These numbers are statistics and recommendation signals, not money.

### 10.4 Rollout

Implemented and tested with local Postgres and Redis in Docker (development only). No separate broker or queue is needed locally or in production.

---

## 11. AI and recommendation architecture

Gemini augments discovery; it does not determine whether a track exists or is playable.

### 11.1 Recommendations (as built, 5a and 5b; no Gemini)

1. Read signals from Postgres: likes (5), songs in own playlists (3), finished (2), started (0.5) and skipped within 30 seconds (-2), from the last 90 days of listening. A signal halves in weight every 30 days.
2. Add them up per artist and genre, and take the top three of each. Spoken word is ignored.
3. Collect candidates from Audius: trending, trending per top genre, and a search per top artist (through the catalog's cache, up to 3 hours old).
4. Leave out songs the person likes, has in a playlist, played in the last 7 days or skipped early, plus spoken word and second uploads of a song. At most two songs per artist.
5. Score: 0.35 artist + 0.35 genre + 0.3 place in its list. The strongest part gives the `reason`.
6. Keep the 20 best in Redis for 30 minutes. A newcomer's set or an incomplete one is not kept.

The weights are starting guesses in `recommendationSettings.ts`, not measured. One genre can dominate the list. The website shows the set as "Made for you" on Home, and hides the shelf for newcomers and on failure.

### 11.2 AI search (as built, 5c and 5d)

1. The sentence (at most 200 characters) is looked up in Redis by hash and model; a saved answer is used for 7 days.
2. The circuit breaker (3 failures, 1 minute) and the daily counters are checked: per person first, then everyone together. If Redis cannot count, the answer is no.
3. Gemini gets fixed instructions and the sentence, never anything about the person. One try, 5 seconds, at most 200 tokens out. Measured on five sentences: about 270 tokens and one second each.
4. The answer must fit our schema: at most three phrases of 60 characters, and a genre and a mood from our own lists or none.
5. Each phrase is an ordinary catalog search. Songs labelled with the mood are one more list (11.2.1). The lists are mixed in turn, each song once and at most two by one artist unless a search names them, and filled up with popular songs of the genre. So the AI cannot invent a track.
6. In every other case a normal search answers, with the reason. Audius only finds songs matching every word, so when a sentence finds nothing its neighbouring word pairs are searched instead.

#### 11.2.1 Songs by mood (as built, 5e)

Audius labels songs with about 25 moods. We offer six and map each to **one** label: sad (Melancholy), romantic (Romantic), happy (Upbeat), calm (Peaceful), party (Energizing), angry (Aggressive). A second label per mood was tried and made the lists worse. `GET /v1/tracks/mood` takes the 50 most played songs with the label, leaves out spoken word and anything over 15 minutes, keeps two per artist and answers with 20. The page is cached for 3 hours and shared by everyone.

`moodOfSearch` in `packages/contracts` decides, without AI, whether a search is only about a mood. The website then shows the row above the normal results; AI search uses it when Gemini cannot help. Limits: the labels are not always right, the words are English only, and everyone gets the same 20 songs.

Logs never contain the sentence, the answer or the key. The website shows, before anything is sent, that the text goes to Google and may be used to improve its products (the free plan's terms). Model limits seen in AI Studio on 1 Jan 2027: 15 requests a minute and 500 a day. Google's day and our UTC day do not start together, so Google can still refuse; that is the `unavailable` case.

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
| Rate limits | Per IP: login 10/min, register 5/10 min, refresh 30/min, everything else 120/min. Per account (hashed email): 10 per 15 min. `Retry-After` is sent. `TRUST_PROXY_HOPS` decides whether `X-Forwarded-For` is trusted (0 = never). Production refuses to start with limits off. |
| Responses | `{ data, meta: { requestId } }`; errors `{ error: { code, message, requestId, details? } }`. The user object is an allow-list: `id`, `email`, `displayName`. |
| Web client | One API client: single-flight session renewal on `ACCESS_TOKEN_EXPIRED`, one retry on `REFRESH_RETRY`, no loops, every answer validated with the shared Zod schemas. The renewal answer must be read to the end or its connection stays open. |
| Refresh secret | There is no `JWT_REFRESH_SECRET`: refresh tokens are opaque and looked up by hash, so only `JWT_ACCESS_SECRET` exists. |

**Several copies of the API (6b).** Vercel can run more than one copy, so the limits that protect accounts and allowances (login, login per account, register, search, search per person, AI search) are counted in Redis for all copies together. The others are counted by each copy on its own, to save Redis commands.

- Every call is counted in memory first. A caller that a copy already blocks never reaches Redis, so a flood cannot use up the free Redis commands.
- If Redis is down, slow (over 250 ms) or out of commands, the count in memory decides. Limits get looser, but never disappear and never break a request.
- Redis keys are hashes of the address or email. The per-person search counter uses the user id.
- The Redis count uses fixed windows, so up to twice the limit can pass around the moment a window ends.
- The circuit breaker and request pacer for Audius and Gemini are still per copy. That is acceptable: each copy protects itself, and the monthly and daily budgets are counted in Redis.

---

## 13. Reliability and degradation behavior

| Failure | Required behavior |
|---|---|
| Audius search unavailable | Use cached page if valid; otherwise return clear upstream-unavailable response |
| Audius stream URL unavailable | Mark track unavailable and let user select another track; no endless retries |
| Gemini unavailable or rate-limited | Use deterministic recommendation/search fallback |
| Redis cache unavailable | Bounded PostgreSQL/provider fallback; avoid retry storm |
| Redis unavailable when an event arrives | No effect: events never touch Redis |
| API unreachable or down when an event is sent | The event waits in the browser outbox and is retried with backoff (1 s up to 60 s); 200 events and 7 days are kept |
| The same event delivered twice (retry, two tabs) | The primary key `(userId, id)` makes the second insert do nothing; counters change once; answer 200 `duplicate` |
| Permanently bad event | The server answers 400 or 404 and the browser drops it; a 500 is dropped after 5 tries; nothing blocks the rest of the queue |
| Many plays of one hit song at once | They serialize on that song's daily row; not yet measured (10.3) |
| PostgreSQL unavailable | Return controlled 503 for data-dependent actions; never pretend a write succeeded |
| Slow third-party provider | Timeout, bounded retry, circuit breaker and cached fallback |
| VM memory pressure | Bounded concurrency and heap size; restart policy; health checks; see Section 14.4 |

Use circuit breakers/timeouts around Audius and Gemini. Retry only transient failures. Respect `Retry-After` when supplied. Do not retry invalid input, authorization failures or permanent 4xx errors indefinitely.

---

## 14. Deployment architecture

### 14.1 Logical deployment

```mermaid
flowchart TB
  USERS[Web users] --> ROUTE{One Vercel project, Singapore}
  ROUTE -- "/api/*" --> API[apps/api - NestJS function]
  ROUTE -- "everything else" --> WEB[apps/web - Next.js]
  WEB -. status check, private .-> API
  API --> NEON[(Neon PostgreSQL)]
  API --> UPSTASH[(Upstash Redis)]
  API --> AUDIUS[Audius API]
  API --> GEMINI[Gemini API]
  USERS -. audio stream direct .-> CDN[Audius audio CDN]
```

### 14.2 Hosting responsibilities

| Component | Deployment | Notes |
|---|---|---|
| Next.js web and NestJS API | One Vercel project (Hobby), region `sin1` | Two services in `vercel.json`. Hobby is for personal, non-commercial use. Services is in Beta |
| API fallback | Render free web service | Sleeps after about 15 minutes idle. The website would then forward `/api/*` with its own rewrite and `API_URL`, as in local development |
| Worker | Not deployed | Nothing needs a background job (ADR-022, ADR-024) |
| PostgreSQL | Neon free tier, Singapore | Pooled address for the app, direct address for migrations |
| Redis | Upstash free tier, Singapore | Cache, rate limits and daily counters. Eviction on; watch the command quota |
| Local development | Docker Compose (`infra/compose.yaml`) | Postgres (`pgvector/pgvector:pg17`) and Redis. Development only |

### 14.3 Free-tier limits

As read on the providers' pages on 2027-01-01. Free plans change, so check again before relying on them. Any paid hosting must be approved explicitly (ADR-012).

| Provider | Per month | What to watch |
|---|---|---|
| Vercel Hobby | 4 hours of active CPU, 1M function calls, 100 GB of traffic | Over the limit the project can be paused. Password hashing costs the most CPU |
| Neon | 100 compute-hours, 1 GB of storage, 5 GB of traffic | It sleeps after 5 idle minutes. An uptime check must call `/health/live`, never `/health/ready`, or the database never sleeps. The home page calls `/health/ready`, so a visit there wakes it |
| Upstash | 500,000 commands, about 250 MB | Each shared rate limit costs one command per allowed call |

Storage is not the tight limit: measured with test data, a song takes about 330 bytes and a listen (start and end) about 430 bytes, so 1 GB holds about 2 million listens.

### 14.4 The API on Vercel

- **It runs our own build output.** Letting Vercel compile the source fails its type check, and `vercel dev` drops the decorator metadata that Nest needs. Vercel checks that the start file exists before it builds, so `vercel.json` points at the committed `apps/api/vercelEntry.js`; after the build it runs `main.js` from `outputDirectory`.
- **That output is packed into one file** (`rolldown.config.ts` → `dist/vercel/main.js`). Vercel turns off `require()` of ES modules, which `@nestjs/throttler` (CommonJS) needs to load Nest 12 (ES modules only). Vercel's `NODE_OPTIONS` setting could turn it back on, but our own checks could not prove that it is respected.
- **Deploying is a manual step.** `git.deploymentEnabled` is `false`. The Build workflow runs `vercel build` and starts the packed API under the same `require()` rule on every push. The Deploy workflow (run by hand, `main` only, after green Checks and Build) repeats that and uploads the same output, so what goes live is what was started.
- **Connections:** the Postgres pool closes idle connections after 5 seconds and is registered with Vercel (`attachDatabasePool`), so none are left open when a copy is paused. Opening a connection gives up after 10 seconds, which leaves time for Neon to wake.
- **Nothing runs after the answer is sent**, so pausing a copy loses no work.
- **Deploying never touches the database.** A person runs the migration first, so each migration must also work with the version that is still live.
- **Checked on 2027-01-01 without an account:** Vercel's own build tool builds both services; the packed API (12 MB) starts on Node 24 and serves register, songs and health checks; through Vercel's local server, `/api/*` reaches the API with secure cookies and working limits.
- **Not checked until the first deployment:** the region setting, which address the API sees for each visitor (`TRUST_PROXY_HOPS=1` is expected), start-up time and CPU use, and Neon and Upstash themselves.

Memory, measured on a Mac on 2026-12-24 for the earlier VM plan: about 165 MB idle and 448 MB at peak under about 2,650 requests a second with a burst of logins.

### 14.5 Vercel monorepo configuration

There is one Vercel project, linked to the repository root. `vercel.json` names the two services and builds each one with Turborepo, which builds the shared packages first. The website's private address for the API comes from a service binding.

Public routes are decided only there: `/api/*` goes to the API, which sees the path without `/api`, and the rest goes to the website. A test checks that this agrees with the path the browser client uses.

### 14.6 Cookies, domains and origins

Cookie authentication works smoothly only when the browser treats the website and the API as the **same site**. A site on `*.vercel.app` calling an API on a different domain makes the cookies third-party, and some browsers block those. Choose one of these before building login in Phase 2 and record the choice in an ADR:

1. **Same origin through the web app:** the web project proxies `/api/*` to the API host (for example with a Next.js rewrite), so the browser only talks to the web origin.
2. **Same site by domain:** serve web and API from subdomains of one domain you own (for example `app.example.com` and `api.example.com`) so `SameSite=Lax` cookies work.

Option 1 needs no custom domain for the first demo; option 2 needs a domain (a small yearly cost).

**Decision (2026-12-18): option 1** (ADR-014). The web app rewrites `/api/*` to the API host. In local development the rewrite targets `http://127.0.0.1:4000`. On Vercel the same path is routed by `vercel.json` instead of the Next.js rewrite, so the browser still sees one origin (ADR-027).

### 14.7 Environment separation

Use separate values for `development`, `preview/staging` and `production`:

- `DATABASE_URL` — pooled PostgreSQL runtime URL.
- `DIRECT_URL` — direct URL, used by migrations only. Without it they use `DATABASE_URL`. Set it where a person runs the migration, not on Vercel.
- `REDIS_URL` — Upstash or local Redis.
- `JWT_ACCESS_SECRET` — server-only access token secret (at least 32 characters; the app rejects the placeholder).
- `JWT_ACCESS_SECRET` is the only token secret: refresh tokens are opaque random values stored as hashes (see 12.1).
- `API_URL` — web server only: where the website reaches the API. On Vercel it is filled in by the service binding; do not set it by hand. `WEB_ORIGIN` — the exact website origin the API accepts. `TRUST_PROXY_HOPS`, `RATE_LIMIT_ENABLED` — see 12.1.
- `AUDIUS_API_KEY` — only in the location permitted by provider docs; centralize provider access.
- `AUDIUS_BEARER_TOKEN` — server-only if the integration actually requires it.
- `GEMINI_API_KEY` — server-only, optional. Without it every AI search is a normal search.
- `GEMINI_MODEL` — model ID (default `gemini-3.1-flash-lite`).
- `AI_SEARCHES_PER_PERSON_PER_DAY` (10), `AI_SEARCHES_PER_DAY` (400) — daily limits, UTC.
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
- If a job runner exists, tune its concurrency based on job duration, database pool usage, Redis command usage and external API rate limits.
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

If a target fails, inspect traces, SQL plans, cache behavior, connection pool and host metrics (especially CPU use on Vercel) before adding infrastructure.

---

## 16. Observability and operations

Instrument:

**API:** request count, route, status, p50/p95/p99 latency, error rate, rate-limit count, event-loop delay.  
**PostgreSQL:** pool active/idle/waiting, query duration, slow query count, transaction failures, storage.  
**Redis:** memory, command count and latency, cache hit ratio.  
**Event pipeline:** events accepted per minute, share of 200 duplicates against 201 new, 400 and 404 rejections, 429s, transaction duration, `playbackEvents` row count.  
**Jobs (only if a runner exists):** queue depth, oldest job age, duration, failure reason.  
**Host:** VM memory use and swap, CPU, process restarts.  
**Providers:** Audius request latency, 429/5xx/timeouts, stream resolution failure ratio, Gemini request latency/429/5xx.  
**Client:** playback start success and buffering/error rate where measurable.

Use structured JSON logs with `requestId`, route, status, duration and safe identifiers. Do not log secrets, tokens, passwords or unnecessary user prompts.

Provide:

- `GET /health/live` — process liveness only.
- `GET /health/ready` — readiness for dependencies required to serve core API traffic.
- If a worker exists: its health through the same endpoints when it runs in the shared process, or through host health checks or a private metrics endpoint when separate; do not expose internal diagnostics publicly without protection.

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

### Phase 4 — Playback events — **Complete** (slices 4a to 4d; see ADR-022)

Built without BullMQ (decided 2026-12-24; the first plan had BullMQ, a sweeper and playback sessions):

- 4a: `playbackEvents` and `dailyTrackStats` tables with their CHECK rules and indexes (integration tests 45 to 83).
- 4b: `POST /v1/playback/events`, idempotent, one transaction, rules for time and listened time (API unit and e2e tests; mutation-checked).
- 4c: the website measures listened time, keeps an outbox in the browser, retries and respects account ownership; the old `POST /v1/me/history` is removed.
- 4d: this documentation and ADR-022 and ADR-023.

**Exit gate (revised):** the API stays responsive (a 79,500-request run with no errors); repeated and replayed events never change a counter twice (database, API and Chrome tests); events sent while the network or the API is down arrive afterwards (real Chrome). **Not tested:** many simultaneous plays of one song (10.3), and the e2-micro itself.

### Phase 5 — Recommendations and Gemini — **Complete** (slices 5a to 5e; see ADR-024 and ADR-025)

- 5a: recommendations API, scored on request and cached. 5b: the "Made for you" shelf.
- 5c: AI search API with daily limits, strict checking and a normal search as fallback. 5d: "Describe a mood" on the website, the privacy note and this documentation.
- 5e: songs by mood ("sad", "love"), and at most two songs per artist in AI results.
- Left out on purpose: a job runner, a recommendations table, AI-written reasons and pgvector (11.3).

**Exit gate:** normal search and recommendations work without Gemini (tests and real Chrome); the model cannot fabricate catalog entries, because it only supplies search words. **Not tested:** many people using AI search at once.

### Phase 6 — Deployment, observability and load tests

- **6b (built, 2027-01-01):** the code is ready for Vercel: shared rate limits, connection handling, `vercel.json` (14, ADR-027). Nothing is deployed yet.
- 6c accounts, 6d first deployment, 6e monitoring and load tests, 6f terms review and going live.
- Configure Neon and Upstash (Singapore); re-check current free-tier limits.
- CI checks: **built (6a, 2027-01-01)**. `.github/workflows/checks.yml` runs format, build, lint, types and all tests on every push and pull request, without secrets. Deployment gates are still to do.
- Add k6 load tests for the expected traffic profile and the 1,000 virtual-user stress scenario, run from a location near the server and, separately, from a location representative of real users.
- Test Redis and provider failure, process crashes, memory pressure and DB pool pressure.
- Publish p50/p95/p99, error rate, memory, queue lag and backlog (if a job runner exists) and connection metrics.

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
- Upstash Redis (cache; there is no job runner)
- Gemini API (model ID confirmed in Google AI Studio before use)
- Audius API
- Vercel for the website and the API, in one project (Render free web service as API fallback)
- Docker Compose for local infrastructure only (Postgres, Redis); no Dockerfile
- GitHub for source control

MANDATORY ARCHITECTURE RULES:
1. One monorepo; apps/web, apps/api and apps/worker are separate workspaces.
2. Start with a modular monolith, not microservices.
3. API and worker share domain packages, database package, contracts and provider adapters.
   If a later phase adds jobs they may run in one process or two.
4. PostgreSQL is the source of truth.
5. Redis is a cache, not the only durable copy of business events.
6. Accepted playback events are written to PostgreSQL with their counters in one
   transaction, idempotent by a client-made event id (ADR-022). Do not introduce a queue
   or a streaming broker without a new ADR.
7. Anything that can be delivered twice must be idempotent in the database and tolerate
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

CURRENT STATE: Phases 0 to 5 are built (see Section 17). Phase 6 is in progress; each slice needs approval. Do not
create files outside the approved phase. Do not commit or push until the product owner
has reviewed the changed files and test results.

IMPLEMENTATION BEHAVIOR:
- Work one approved phase at a time.
- Before a feature, explain request flow, data flow, SQL/query behavior, failure cases and
  architectural trade-offs.
- After implementation, report changed files, tests, actual test results and known limitations.
- For database performance work, show generated SQL and EXPLAIN ANALYZE where applicable.
- For anything that can be delivered twice or retried, demonstrate duplicate delivery and failure recovery tests (and, if a job runner is ever added, worker crash and Redis-outage tests).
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
| ADR-007 | Redis for cache; no durable business data stored only in Redis. History: it also named BullMQ for jobs; that part is replaced by ADR-022 (a runner is decided in Phase 5) | Accepted (BullMQ part replaced) |
| ADR-008 | Durable `playbackEvents` in PostgreSQL + BullMQ processing + periodic sweeper. History: v2.0 used a transactional outbox and Kafka; both dropped on 2026-12-18 as unnecessary cost and complexity at this scale. On 2026-12-24 the BullMQ processing and sweeper were also dropped (ADR-022) | Superseded by ADR-022 |
| ADR-009 | Gemini is an optional discovery assistant, not the source of track truth | Accepted |
| ADR-010 | pgvector added only after baseline recommendations and data corpus exist | Accepted |
| ADR-011 | Scale based on measured load tests, not user-count assumptions | Accepted |
| ADR-012 | Hosting: web on Vercel Hobby; API + worker as one process on a Google Cloud e2-micro VM; Render free web service as fallback; any paid hosting needs explicit approval. History: on 2027-01-01 the VM was replaced by Vercel (ADR-027); the website, the Render fallback and the approval rule stay | Accepted (API part replaced by ADR-027) |
| ADR-013 | Auth: email + password (Argon2id), short-lived access token + rotating refresh session in HttpOnly cookies, CSRF protection | Accepted |
| ADR-014 | Cookie/origin strategy: the Next.js web app proxies `/api/*` to the API host (rewrite), so the browser only talks to the web origin. No custom domain needed; no CORS in production. Decided 2026-12-18. | Accepted |
| ADR-015 | Database naming: tables and columns are camelCase (`userSessions.refreshTokenHash`), not snake_case; quote names in raw SQL. Decided 2026-12-18. | Accepted |
| ADR-016 | Web UI library: HeroUI v3, adopted after a time-boxed trial on 2026-12-18 (builds on Next 16, tokens bridged, ~100-line login form with no utility classes). Costs accepted: Tailwind v4 as a build dependency, a ~30-line token bridge, selective CSS imports (85 KB instead of 477 KB), `role="alert"` added by hand. Fallback if it hurts: React Aria Components with our own CSS. | Accepted |
| ADR-017 | Strict TypeScript standard: maximal compiler flags plus type-aware lint rules (no `any`, `!`, `as` in source; braces; explicit boolean checks), enforced in CI with `--deny-warnings`. Decided 2026-12-22. | Accepted |
| ADR-018 | Auth as built: Argon2id; 15-minute access JWT plus rotating opaque refresh token in HttpOnly cookies; both cookies live for the login lifetime so an expired access token is distinguishable from no login; Origin check instead of a CSRF token; in-memory rate limits (single API process). Details in 12.1. | Accepted |
| ADR-019 | Catalog as built: provider code lives inside the API (`musicProviders/`), not a new package; the play link is JSON `{ url, expiresAt }`, not a 302 redirect, so the web app controls retries and never navigates to a signed address; every catalog route needs a login; unplayable tracks are hidden; search pages are cached 60 s and kept 6 h as a stale fallback (not 24 h, to bound Redis memory); play links are never stored. Details in 8.1. Decided 2026-12-22. | Accepted |
| ADR-020 | Web app as built: the layout follows Apple Music's web player (sidebar, player along the top, covers and rows), with a warm-neutral palette and no brand colour; one `<audio>` in the root layout so music survives navigation; player and list loading are plain classes tested without a browser; search runs on Enter, not while typing; play links are asked for on demand and never stored. Details in 4.1.1. Decided 2026-12-22. | Accepted |
| ADR-021 | Library as built: playlists are private only (no visibility column); "recently played" is one row per song with a play count, not a log (the log is Phase 4); a song appears once per playlist; limits of 100 playlists, 1,000 songs per playlist and pages of 50 live in `packages/contracts`; reordering is a position endpoint under a row lock with a deferrable unique `(playlistId, position)`, not a whole-list reorder; times that page lists are `timestamptz(3)` so a JavaScript cursor cannot skip rows; another person's playlist is a plain 404; the website keeps likes and playlists in plain classes (`LikeStates`, `PlaylistsStore`) and applies changes at once, rolling back with a notice when the server refuses; a play is reported once when a song starts, never on resume or retry, and a failure never interrupts the music. Details in 4.1.2 and 8.2. Decided 2026-12-23. | Accepted |
| ADR-022 | Playback events as built: one `playbackEvents` table (kinds `started` and `ended`) and `dailyTrackStats`, written with the recently-played row in **one transaction**, idempotent by a browser-made event id (primary key `(userId, id)`, `ON CONFLICT DO NOTHING`, counters change only for a new row). No queue, sweeper, `processedEvents` or sessions table; Redis is never touched. A play counts at the start. `POST /v1/playback/events` replaces `POST /v1/me/history` (removed). The browser keeps unsent events in a localStorage outbox (200 events, 7 days), labelled per user, and measures only the time audio is really playing. Options not chosen: BullMQ with a sweeper (an extra moving part and Upstash commands for work that fits in the request), progress events (more traffic, little value), a sessions table. Trade-offs accepted: the listened time comes from the browser; the hot song's daily row is a contention point (unmeasured, 10.3); a killed phone tab loses an end event. Whether a job runner is needed is decided in Phase 5. Decided 2026-12-24. | Accepted |
| ADR-023 | Docker is for local development only. The API is deployed as plain Node under systemd on the e2-micro, built in CI and never on the 1 GB VM, started with `--max-old-space-size=256`. Reason: the VM has about 1 GB of RAM, the API needs 150 to 450 MB on its own (measured on a Mac, 14.4), and a container runtime would add its own cost; a simpler process is easier to measure. `infra/compose.yaml` stays for local Postgres and Redis. Revisit if the host changes (for example a platform that deploys containers). Decided 2026-12-24. History: the VM and systemd part was replaced by ADR-027; there is still no Docker in production. | Accepted (VM part replaced by ADR-027) |
| ADR-024 | Recommendations as built: worked out inside the request with plain weighted scoring and kept in Redis for 30 minutes. No job runner, no `recommendationItems` table and no pgvector: the first answer takes about two seconds and nothing has to be ready beforehand. Reasons are data from the scoring (`artist`, `genre`, `trending`), not AI text. Spoken word is left out. Trade-offs accepted: a new like can take 30 minutes to count, the first visit is slower, and the weights are unmeasured guesses. Revisit if the first answer becomes too slow, or if suggestions must be ready in advance. Details in 11.1. Decided 2027-01-01. | Accepted |
| ADR-025 | AI search as built: Gemini turns a sentence into at most three searches and Audius finds the songs. Gemini gets the sentence only. `gemini-3.1-flash-lite` was chosen by measurement: about one second and 270 tokens, where two larger free models took from 6 seconds to over 4 minutes and allow 20 requests a day instead of 500. One try with no retry, because a normal search is a good fallback. Limits are counted in Redis (10 per person and 400 in total a day) and there is no `aiUsage` table. Options not chosen: free AI gateways such as FreeLLMAPI and OmniRoute (meant for personal use, one more service on a 1 GB server, and text sent to many companies). Details in 11.2. Decided 2027-01-01. | Accepted |
| ADR-026 | Songs by mood come from Audius's own mood labels, one label per mood, and a fixed word list decides when a search is a mood. Options not chosen: asking Gemini for every search (uses up the daily allowance and sends ordinary searches to Google) and replacing the title matches (someone typing "love" may want a song called Love). Details in 11.2.1. Decided 2027-01-01. | Accepted |
| ADR-027 | The website and the API run as two services of one Vercel project in Singapore, replacing the Google Cloud VM (ADR-012, ADR-023). Reasons: no server to maintain, one address for both (so cookies stay first-party and the API is not behind a second proxy), the region is close to users in India, and no billing account with a possible charge for the public IP address. Limits that protect accounts and allowances are therefore counted in Redis. Options not chosen: the VM (US only when free, and the owner would run it), two Vercel projects (a second hop that hides the visitor's address), and Render (sleeps, then takes about a minute to wake; kept as the fallback). Trade-offs accepted: Services is in Beta, the plan is for non-commercial use only, and the CPU allowance is small. Details in 14. Decided 2027-01-01. | Accepted |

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
- [x] Playback events are inserted durably, idempotent by a client-made id, with their counters in one transaction (4b, ADR-022).
- [x] A repeated or replayed event changes no counter twice (database, API and Chrome tests).
- [x] Events sent while offline or while the API is down arrive afterwards (browser outbox, real Chrome).
- [x] One person's unsent events are never sent as another person (real Chrome).
- [ ] The many-plays-of-one-song contention on `dailyTrackStats` is measured (Phase 6 load test).
- [x] The job-runner decision is made and recorded: none is needed (ADR-024).

### AI and resilience
- [x] Gemini keys are server-only and the model ID is confirmed and configured.
- [x] Model output is schema-validated.
- [x] Gemini failure does not break normal search/playback.
- [x] LLM cannot create fictional tracks or stream URLs.
- [ ] Redis failure has bounded fallback behavior.

### Deployment and measurement
- [ ] Web deployment uses `apps/web` from the monorepo.
- [ ] The API runs on Vercel next to the website, and its CPU use is measured against the free allowance.
- [ ] Rate limits see each visitor's own address on the real host.
- [x] Rate limits hold across several copies of the API (6b: two copies, one real Redis).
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
- BullMQ with NestJS (only if a later phase adopts it): https://docs.bullmq.io/guide/nestjs/
- Prisma documentation: https://www.prisma.io/docs
- Neon connection pooling: https://neon.com/docs/connect/connection-pooling
- Upstash Redis pricing/limits: https://upstash.com/docs/redis/overall/billing
- Vercel Services: https://vercel.com/docs/services
- Vercel Hobby plan: https://vercel.com/docs/plans/hobby
- Neon plans: https://neon.com/docs/introduction/plans
- Upstash eviction: https://upstash.com/docs/redis/features/eviction
- Render free plan limitations (fallback): https://render.com/docs/free
- Gemini API: https://ai.google.dev/gemini-api/docs
- Audius API: https://docs.audius.co/api/
- Audius JavaScript SDK: https://docs.audius.co/sdk/

---

## Final implementation rule

**The blueprint is an architecture target, not permission to build everything at once.** Claude Code must inspect the current repository, explain gaps, propose the smallest safe phase, obtain approval and then implement one phase at a time. The product owner approves architecture and learns from the system's measured behavior; Claude Code performs the coding and testing.
