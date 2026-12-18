# SOUNIQO

A web music discovery and streaming app. One TypeScript monorepo (pnpm + Turborepo).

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
- Docker Desktop

## Quick start

```bash
pnpm install
cp .env.example .env     # local development values; .env is git-ignored
pnpm infra:up            # starts Postgres and Redis in Docker
pnpm dev                 # web :3000, api :4000, worker
```

Then open <http://localhost:3000>. The page shows whether the API is connected.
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

## Database

Prisma 7 with PostgreSQL. The schema is `packages/database/prisma/schema.prisma`; migrations live in `packages/database/prisma/migrations` and are committed. The generated client (`src/generated`) is not committed: `pnpm db:generate` creates it.

- Tables and columns are camelCase (`userSessions.refreshTokenHash`). In raw SQL, quote identifiers: `SELECT "userId" FROM "userSessions"`.
- Change the schema by editing `schema.prisma`, then `pnpm db:migrate -- --name what_changed`. Never edit a migration that has been applied anywhere else.
- Integration tests run against their own `souniqotest` database, created automatically, so they can never touch development data.

## Naming

camelCase for file names, variables, constants and functions (`healthService.ts`, `probeTimeoutMs`, `getApiStatus`). `pnpm lint` enforces file names and declared names.

Exceptions, because a tool or the language requires them: React components, classes and types stay PascalCase (`StatusPill`, `HealthService`, `type Env`); environment variable names stay `UPPER_SNAKE_CASE` (`DATABASE_URL`); CSS class names and custom properties stay kebab-case (`status-pill__dot`, `--color-success`); tool-mandated file names (`next.config.ts`, `tsconfig.json`, `README.md`, `.env.example`) are kept.

## Styling (apps/web)

No long utility class strings in components. Styling lives in two plain CSS files:

| File                        | Holds                                                                                                                             |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `src/styles/globals.css`    | Design tokens (colors, spacing, font sizes, radii, dark-mode values as CSS variables), then a small reset and base element styles |
| `src/styles/components.css` | Page and component styles, using only `var(--token)` values and `block__element--modifier` class names                            |

Reusable components live in `src/components/ui/` and use short class names such as `status-pill status-pill--success`. Use a token instead of a raw color or size; to change the look of the whole app, edit the tokens at the top of `globals.css`.

## Secrets

Never commit real credentials. Only `.env.example` (names and local placeholders) is tracked.
