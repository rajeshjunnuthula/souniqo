# SOUNIQO: working rules for Claude Code

Instructions for [Claude Code](https://claude.com/claude-code) when it works in this repository. People can read them too, but [CONTRIBUTING.md](CONTRIBUTING.md) is the better start. They apply to SOUNIQO only.

## Project in one paragraph

One pnpm + Turborepo TypeScript monorepo. `apps/web` (Next.js 16 + HeroUI v3), `apps/api` (NestJS 12 + Prisma 7 + Postgres), `apps/worker` (NestJS background worker), `packages/contracts` (shared Zod schemas), `packages/database` (Prisma schema and migrations), `packages/config` (shared tsconfig). Music comes from the Audius API. Architecture and decisions: `docs/architecture/architectureBlueprint.md`. Day-to-day commands: `README.md`.

## Rules

- **Code standards and naming:** README "Code standards" and "Naming". Strict TypeScript, enforced by `pnpm lint` (warnings fail) and `pnpm typecheck`. Never loosen a rule to make code pass; fix the code.
- **Maintainability patterns:** follow the skill below.
- **Styling:** two CSS files only (`apps/web/src/styles/globals.css`, `components.css`), design tokens, HeroUI components through props. No Tailwind utility classes in TSX.
- **Database:** tables and columns are camelCase; quote them in raw SQL. Tests use the separate `souniqotest` database.
- **Secrets:** never commit `.env`. Never print the JWT secret or the Gemini key. This repository is public.
- **Other people's work:** never add album covers, songs or screenshots that show them.
- **Git:** use the identity already set in the repository and never change it. Commit messages carry no `Co-Authored-By` trailer. Commit and push only when asked. Stage files by name, not with `git add -A`.
- **Checks:** GitHub runs the steps in `.github/workflows/checks.yml` on every push. Run them locally first, and never skip or weaken one to get a green tick.
- **Process:** design first, get approval, then build in small slices; report what was verified, including failures. Security-relevant code gets mutation checks (break the rule on purpose and confirm a test fails).
- **Dev servers:** check ports before starting one, use a spare port for verification runs, and stop only the process you started. The developer may already have `pnpm dev` running.

## Maintainability patterns (imported)

@.claude/skills/souniqo-code-patterns/SKILL.md
