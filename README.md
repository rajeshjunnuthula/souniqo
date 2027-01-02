# SOUNIQO

[![Checks](https://github.com/rajeshjunnuthula/souniqo/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/rajeshjunnuthula/souniqo/actions/workflows/checks.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

An open-source website for finding and playing music. The songs come from [Audius](https://audius.co), a free music service where artists upload their own work.

![Searching for "happy" shows a row of happy songs above the usual results](docs/images/searchByMood.png)

- **Search by feeling:** "sad" finds songs that are sad, not just songs with "sad" in the title.
- **Describe a mood:** type "calm piano for studying" and Google Gemini turns it into searches. Optional: without a key it is a normal search.
- **Made for you:** suggestions from what you like and play, with the reason for each. No AI involved.
- **Your library:** likes, playlists and recently played.
- **A player that keeps going** while you browse, with media keys and lock-screen controls.

![Describing a mood finds songs for a whole sentence](docs/images/describeAMood.png)

The screenshots use placeholder covers, because album art belongs to the artists.

> SOUNIQO is a side project and is not online yet: you run it on your own computer. It is not affiliated with Audius or Google.

## What is inside

Next.js, NestJS, PostgreSQL (Prisma) and Redis in one TypeScript monorepo (pnpm + Turborepo).

| Workspace            | What it is                                |
| -------------------- | ----------------------------------------- |
| `apps/web`           | Next.js website                           |
| `apps/api`           | NestJS HTTP API                           |
| `apps/worker`        | NestJS background worker                  |
| `packages/contracts` | Shared Zod schemas and types              |
| `packages/config`    | Shared TypeScript configuration           |
| `infra/`             | Local Postgres and Redis (Docker Compose) |
| `docs/architecture/` | System design and decisions               |

## Prerequisites

- Node.js 22.18 or newer (`.nvmrc` pins 26 for development)
- pnpm 12 (`corepack` is not needed; `brew install pnpm` works)
- Docker Desktop (only for the local Postgres and Redis; production does not use Docker)

## Quick start

```bash
git clone https://github.com/rajeshjunnuthula/souniqo.git
cd souniqo
pnpm install
cp .env.example .env     # local development values; .env is git-ignored
```

Open `.env` and replace the value of `JWT_ACCESS_SECRET` with the output of `openssl rand -hex 32`. The API refuses to start with the placeholder. Then:

```bash
pnpm infra:up            # starts Postgres and Redis in Docker
pnpm db:generate         # creates the database client
pnpm db:migrateDeploy    # creates the tables
pnpm build               # builds the shared packages once
pnpm dev                 # web :3000, api :4000, worker
```

Then open <http://localhost:3000> and create an account. Music works straight away. For AI search, add a free Gemini key (see [Recommendations and AI search](#recommendations-and-ai-search)).
Health checks: <http://localhost:4000/health/live> and <http://localhost:4000/health/ready>.

## Commands (run from the repository root)

| Command                                       | Does                                  |
| --------------------------------------------- | ------------------------------------- |
| `pnpm dev`                                    | Run web, api and worker in watch mode |
| `pnpm build`                                  | Build everything                      |
| `pnpm typecheck`                              | Type-check every workspace            |
| `pnpm lint`                                   | Lint with oxlint                      |
| `pnpm test`                                   | Unit tests                            |
| `pnpm test:e2e`                               | API end-to-end tests                  |
| `pnpm format` / `pnpm format:check`           | Prettier                              |
| `pnpm infra:up` / `infra:down` / `infra:logs` | Local Postgres + Redis                |

## Automatic checks

GitHub runs formatting, build, lint, type checks and all the tests on every push and pull request (`.github/workflows/checks.yml`), on a clean machine with its own Postgres and Redis. It needs no secrets: the tests use a fake music service and a fake AI. To run the same checks yourself, see [CONTRIBUTING.md](CONTRIBUTING.md#make-a-change).

Lint needs `pnpm build` to have run once, because it reads the types of the built packages.

## Deployment

The plan is one [Vercel](https://vercel.com) project for the website and the API, with the database on [Neon](https://neon.com) and Redis on [Upstash](https://upstash.com), all in Singapore. It is **not live yet**.

- **`vercel.json`** sends `/api/*` to the API and everything else to the website. It uses Vercel Services, which is in Beta.
- **The API runs from its own build output**, packed into one file (`apps/api/dist/vercel/main.js`), because Vercel does not allow something our rate-limit package does. Why: `apps/api/rolldown.config.ts`. `vercel dev` recompiles the source in a way NestJS cannot use, so use `pnpm dev` for local work.
- **A push never deploys.** The **Build** workflow builds the app the way Vercel does and starts the packed API. To go live, open **Actions → Deploy → Run workflow** on GitHub with `main` selected. It refuses a commit whose Checks or Build have not passed, and it checks the live site at the end. It needs the repository secret `VERCEL_TOKEN`.
- **Creating the tables** is a separate step that a person runs: `pnpm db:migrateDeploy` with `DIRECT_URL` set to Neon's direct address. The app itself uses the pooled address in `DATABASE_URL`.
- **Settings for the API:** `APP_ENV=production`, `WEB_ORIGIN`, `DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `TRUST_PROXY_HOPS=1` and, if you want AI search, `GEMINI_API_KEY`.

Details and open questions: blueprint section 14.

## Accounts and login

Open <http://localhost:3000/register> to create an account, then log in at `/login`. The home page shows who is signed in.

- **How it works:** passwords use Argon2id. Login sets two HttpOnly cookies (a 15-minute access token and a rotating refresh token); page JavaScript cannot read either. The web app renews the access token quietly when it expires. Full design: blueprint section 12.1.
- **Why `/api/...`:** the browser only talks to the website's own address. Next.js forwards `/api/*` to the API (`API_URL`, default `http://127.0.0.1:4000`), which keeps the cookies first-party. After changing `API_URL`, restart `pnpm dev`.
- **Required in `.env`:** `JWT_ACCESS_SECRET`, at least 32 random characters. The placeholder from `.env.example` is rejected on purpose. Generate one with `openssl rand -hex 32`. Never commit `.env` and never print the secret.
- **Rate limits** apply to login, register and refresh (for example 10 logins a minute per IP). Login, register and search are counted in Redis, so several copies of the API share one count; without Redis each copy counts on its own. If you lock yourself out while testing, wait a minute.
- **Tests:** `pnpm test:e2e` runs the auth flows against a real Postgres (`souniqotest`). The browser-level behaviour (cookies, silent renewal, redirects) was verified by hand in Chrome, not by an automated browser suite.

## Music catalog (Audius)

Five routes serve the music. All of them need a login; the audio itself is never proxied (the browser plays it straight from Audius).

| Route                                           | Answers                                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------------ |
| `GET /v1/tracks/search?q=&limit=&cursor=`       | A page of tracks plus `nextCursor`                                                   |
| `GET /v1/tracks/trending?genre=&limit=&cursor=` | The same, for what is trending (`genre` from a fixed list of 50)                     |
| `GET /v1/tracks/mood?mood=sad`                  | 20 popular songs with a mood: `sad`, `romantic`, `happy`, `calm`, `party` or `angry` |
| `GET /v1/tracks/:id`                            | One track (`:id` is our own UUID, never an Audius id)                                |
| `GET /v1/tracks/:id/stream`                     | `{ url, expiresAt }`: a fresh play link, valid about 15 minutes                      |

- **What you get back:** only `id`, `title`, `artistName`, `albumName`, `artworkUrl`, `durationMs`, `genre`. Tracks that cannot be played are left out; a removed track answers 410 `TRACK_UNAVAILABLE`.
- **Play links are never stored.** They are made on every request and sent with `Cache-Control: no-store`. If the player gets an audio error, ask for a new link.
- **Limits:** 30 searches or trending calls a minute per IP, 60 track or play-link calls a minute per IP, and 120 searches an hour per user (every distinct search is kept in Redis for a few hours).
- **If Audius is down:** an older cached page is served if there is one, otherwise 502 `UPSTREAM_UNAVAILABLE`. If Postgres is down: 503. If Redis is down, the catalog keeps working without its cache.
- **Settings** (both optional, see `.env.example`): `AUDIUS_API_URL` (https, default `https://api.audius.co`) and `AUDIUS_MONTHLY_REQUEST_LIMIT` (default 500000, the free plan). Warnings are logged at 80% of the month.
- **Redis memory:** search pages are kept for 6 hours. On a hosted Redis (Upstash) turn **Eviction** on, so a full database drops old entries instead of refusing writes.
- **Tests:** `pnpm test:e2e` uses a fake music service, so it never touches the internet. `pnpm --filter @souniqo/api test:live` talks to the real Audius (about 16 requests) and fetches the first kilobyte of a real track. Run it after changing anything in `musicProviders/`.

## Recommendations and AI search

| Route                        | Answers                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `GET /v1/me/recommendations` | Up to 20 songs picked from what you like and play, each with the reason                          |
| `POST /v1/ai/music-search`   | Up to 20 songs for a sentence (`{ "text": "calm piano for studying" }`), and how they were found |

- **Recommendations** use plain scoring, no AI: favourite artists, favourite genres and popularity. Songs you already like, have in a playlist, played this week or skipped are left out, and so is spoken word. A set is kept in Redis for 30 minutes.
- **AI search** sends Google Gemini the sentence and nothing else (no name, email or history). Gemini answers with up to three short searches, and a mood and genre if they fit; the songs themselves always come from Audius.
- **Turning it on:** create a free key in [Google AI Studio](https://aistudio.google.com) and put it in `.env` as `GEMINI_API_KEY`. Without a key everything still works: an AI search is then a normal search.
- **Limits:** `AI_SEARCHES_PER_PERSON_PER_DAY` (10) and `AI_SEARCHES_PER_DAY` (400, for everyone together; Google's free plan allowed this model 500 a day on 1 Jan 2027). Days are UTC. A sentence asked before is answered from Redis for 7 days and costs nothing.
- **When the AI cannot help** (limit reached, slow, down, no key, or not about music) a normal search answers, and the page says why.
- **Free plan and privacy:** Google may use what is sent on the free plan to improve its products. The website says so before anything is typed.

## Your library (likes, history, playlists)

Everything here needs a login and belongs to one person. Someone else's playlist answers 404, the same as one that does not exist.

| Route                                                                    | Does                                                                                                                                      |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `PUT` / `DELETE /v1/me/likes/:trackId`                                   | Like / unlike a song (204, safe to repeat)                                                                                                |
| `GET /v1/me/likes?cursor=`                                               | Liked songs, newest first, 50 a page                                                                                                      |
| `GET /v1/me/likes/status?trackIds=a,b`                                   | Which of up to 50 songs are liked (for the hearts on a page)                                                                              |
| `POST /v1/playback/events` `{ type, eventId, trackId, occurredAt, ... }` | The player reports a song started (`started`) or a listen ended (`ended`, with `outcome` and `listenedMs`). 201 new, 200 already received |
| `GET /v1/me/history?cursor=`                                             | Recently played, most recent first, 50 a page                                                                                             |
| `GET` / `POST /v1/me/playlists`                                          | List your playlists / create one `{ name }`                                                                                               |
| `GET` / `PATCH` / `DELETE /v1/playlists/:id`                             | Read (with songs, 50 a page) / rename / delete                                                                                            |
| `POST /v1/playlists/:id/tracks` `{ trackId }`                            | Add a song: 201 added, 200 `added: false` if already there, 404 unknown song, 409 full                                                    |
| `DELETE /v1/playlists/:id/tracks/:trackId`                               | Remove a song (204)                                                                                                                       |
| `PUT /v1/playlists/:id/tracks/:trackId/position`                         | Move a song `{ position }` (0 is the top; a place past the end means the end)                                                             |

- **Rules:** playlists are private. A song appears once per playlist. A name is trimmed, runs of spaces become one, at most 100 characters, no hidden control characters. At most 100 playlists per person and 1,000 songs per playlist (409 `LIMIT_REACHED`).
- **History is one row per song** with a play count and the time it last started, not a log of every play. The log is the playback events table; a `started` event updates the history row in the same transaction.
- **Playback events** (`POST /v1/playback/events`): one event per call, with an id the browser makes. The same id twice is safe (200 `duplicate: true`; nothing is counted twice). The event, the history row and the day's counters are written in one transaction, and Redis is not involved. A play counts when the song starts; `ended` adds how long it was really heard (paused time is not counted). The website keeps unsent events in the browser (200 events, 7 days) and retries them, and never sends one person's events as another's. There is no queue or background job for this.
- **Taken-down songs** stay in your library, marked `isAvailable: false`, so a playlist never silently loses a song.
- **Limits per IP:** like or unlike 60 a minute, playlist changes 60 a minute, playback events 300 a minute.
- **Safe under double clicks and two tabs:** changing one playlist takes a row lock, so positions never get gaps or duplicates; creating a playlist locks the user row so the cap of 100 cannot be beaten by a race.
- **Tests:** `pnpm test:e2e` covers every route with real Postgres and Redis (including someone else's playlist, the caps and concurrent changes); `pnpm test:integration` checks the tables' rules in the database itself.

## Database

Prisma 7 with PostgreSQL. The schema is `packages/database/prisma/schema.prisma`; migrations live in `packages/database/prisma/migrations` and are committed. The generated client (`src/generated`) is not committed: `pnpm db:generate` creates it.

- Tables and columns are camelCase (`userSessions.refreshTokenHash`). In raw SQL, quote identifiers: `SELECT "userId" FROM "userSessions"`.
- Change the schema by editing `schema.prisma`, then create the migration without applying it: `pnpm --filter @souniqo/database exec prisma migrate dev --name what_changed --create-only`. Never edit a migration that has been applied anywhere else.
- **Read the generated SQL before applying it.** Prisma cannot model the deferrable unique rule on playlist positions, so it adds `DROP INDEX "playlistTracks_playlistId_position_key"` to every new migration. **Delete that line**, or the rule disappears (an integration test fails if it does). Rules Prisma cannot model (CHECKs, deferrable keys) are added by hand at the bottom of the SQL.
- Apply with `pnpm db:migrateDeploy`, not `migrate dev`: after applying, `migrate dev` sees the same "drift" and waits for a name for a second migration.
- Integration tests run against their own `souniqotest` database, created automatically, so they can never touch development data.

## Code standards (TypeScript)

Strict by default, enforced by the compiler and the linter, so `pnpm typecheck` and `pnpm lint` must stay green. Never loosen a rule to make code pass; fix the code.

- **Compiler** (`packages/config/tsconfig.base.json`, and the same flags in `apps/web/tsconfig.json`): `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`. (The web app leaves `noUnused*` to the linter because Next.js's generated files break them.)
- **No `any`, no `!`, no `as` in source.** Use `unknown` and narrow it, a type guard, or a Zod schema. Test doubles may use `as`, and only there.
- **One source of truth for types:** Zod schemas in `packages/contracts`, with `z.infer` for the types. Do not re-declare them by hand.
- **Always braces** on `if`/`else`/`for`/`while`; `===` only; explicit comparisons instead of truthiness (`value !== undefined`, not `if (value)`); `??` instead of `||` for defaults.
- **`import type`** for types. Explicit return types on exported functions. Exhaustive `switch` on unions.
- **Errors:** throw `ApiException` or `Error` subclasses, catch as `unknown`, never swallow, never `console` (use Nest's `Logger`).
- **Index signatures** use brackets (`process.env['X']`) so a typo is a compile error.
- Lint runs with `--deny-warnings`: a warning fails the build.

Maintainability patterns (explicit return types, unions over boolean flags, named constants, config-driven logic, shared API logic, `Pick`/`Omit`/`Partial`, dependency injection) are written up, with examples from this repo, in the project skill `.claude/skills/souniqo-code-patterns/SKILL.md`. It applies to this repository only. `CLAUDE.md` at the repo root holds the working rules for Claude Code and imports the skill, so both load whenever it works here.

## Naming

camelCase for file names, variables, constants and functions (`healthService.ts`, `probeTimeoutMs`, `getApiStatus`). `pnpm lint` enforces file names and declared names.

Exceptions, because a tool or the language requires them: React components, classes and types stay PascalCase (`StatusPill`, `HealthService`, `type Env`); environment variable names stay `UPPER_SNAKE_CASE` (`DATABASE_URL`); CSS class names and custom properties stay kebab-case (`status-pill__dot`, `--color-success`); tool-mandated file names (`next.config.ts`, `tsconfig.json`, `README.md`, `.env.example`) are kept.

## Using the website

Log in and you get the app: a sidebar on the left (Home, Search, your Library, your name and Log out), the player along the top, and the page below. On a phone the sidebar becomes a bar at the bottom with the player just above it. Visitors who are not logged in see only the landing page; any other page sends them to `/login`.

| Page                    | What it does                                                                                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                     | A search box, then "Made for you" (once you have liked or played something) and "Trending now" as rows of covers. The dropdown narrows trending to one of 50 genres. |
| `/search?q=...`         | Press Enter in the search box to see results as rows. "Load more" adds the next page. The words are in the address, so Back, Forward and sharing a link work.        |
| `/search?q=...&by=mood` | "Describe a mood" under the search box: songs for a sentence, with a line that says what was searched for.                                                           |
| `/library/liked`        | Songs you liked, newest first, with Play and Shuffle.                                                                                                                |
| `/library/recent`       | What you played lately, each song once, with "2 hours ago" and how many times.                                                                                       |
| `/playlists/:id`        | One playlist: cover mosaic, name, "12 songs · 38 min", Play, Shuffle, and a "…" menu to rename or delete it.                                                         |
| `/library`              | The same list as the sidebar's Library section, as a page. On a phone it is the third tab in the bottom bar.                                                         |

- **Moods:** searching for just a mood ("sad", "love songs", "party music") shows a row of songs with that feeling above the usual results. It needs no AI. "Sad Girls Luv" is a title, so it gets no row. The words are listed in `packages/contracts/src/mood.ts` (English only for now).
- **Searching:** it runs on Enter or the search key, never while typing. That keeps well inside the limits (30 a minute per IP, 120 an hour per user).
- **Playing:** press a cover or a row. The rest of that list becomes the queue, so Next and Previous move through it. Pressing the track that is already loaded pauses or resumes it. Music keeps playing while you move between pages, and stops when you log out.
- **Player:** previous, play or pause, next, a seek bar with both times, and volume (remembered between visits). Media keys, headphone buttons and the lock screen work too.
- **If something goes wrong:** a list shows the reason and a "Try again" button (the music service is down, you are offline, or you hit a limit and need to wait). A track that was taken down is skipped with a notice; after three in a row the player stops.
- **Hearts:** every song row has one. It fills at once and goes back, with a notice, if the server refuses. Pressing it several times quickly sends one request at a time, so the last press wins.
- **The "…" menu on a song:** Add to playlist (your playlists, or "New playlist…", which creates it and adds the song). Inside a playlist it also has Remove, Move up, Move down and Move to top. The change shows at once; if it fails you get a notice and the list reloads to match the server.
- **Playlists:** the sidebar lists them with their cover mosaic. Delete always asks first and says the songs themselves stay.
- **Recently played:** the player tells the API once when a song starts (not on resume, not when it retries after an audio error). A failure there never interrupts the music.
- **Colours:** warm neutrals only (cream, fossil, ash, charcoal, carbon). Edit the tokens at the top of `globals.css` to change them.

## UI components and styling (apps/web)

UI components come from **HeroUI v3** (built on React Aria, so keyboard and screen-reader support is included). HeroUI needs Tailwind CSS v4, which runs as a build tool only: **we never write Tailwind utility classes in components.** The decision is recorded as ADR-016.

Styling lives in two plain CSS files:

| File                        | Holds                                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `src/styles/globals.css`    | Design tokens, the HeroUI bridge, HeroUI's stylesheet imports, then a small reset and base element styles      |
| `src/styles/components.css` | Our own page and component styles, using only `var(--token)` values and `block__element--modifier` class names |

Rules that keep this working:

- **Use HeroUI components through their props** (`fullWidth`, `isPending`, `variant`), plus our short class names. HeroUI's docs examples use Tailwind classes such as `w-full max-w-64`; do not copy those.
- **Tokens are the source of truth.** The "HeroUI bridge" block in `globals.css` points HeroUI's variables (`--accent`, `--surface`, ...) at our tokens, so light and dark follow our `prefers-color-scheme` rule. Do not use HeroUI's `.dark` class. To change the look, edit our tokens.
- **Import only the HeroUI stylesheets we use.** Importing everything would ship ~480 KB of CSS on every page; the selective imports ship ~85 KB. When you use a new HeroUI component, add its `@import '@heroui/styles/components/<name>.css' layer(components);` line to `globals.css`. A test (`herouiStyles.spec.ts`) fails and names the missing line if you forget. File names are not always the kebab-case of the component (it is `textfield.css`).
- **HeroUI's `Alert` has no ARIA role.** Always pass `role="alert"` so screen readers announce it.
- Pending buttons: HeroUI switches the button to `type="button"` while `isPending`, which also blocks double submits.

## Secrets

Never commit real credentials. Only `.env.example` (names and local placeholders) is tracked.

## Contributing

Bug reports, ideas and pull requests are welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md). Found a security problem? Please report it privately, as described in [SECURITY.md](SECURITY.md).

## License

The code is released under the [MIT License](LICENSE). That covers the code only: the music and artwork belong to their artists, and if you run SOUNIQO you need to follow the terms of [Audius](https://audius.co) and [Google Gemini](https://ai.google.dev/gemini-api/terms) yourself.
