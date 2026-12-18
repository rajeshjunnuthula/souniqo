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
