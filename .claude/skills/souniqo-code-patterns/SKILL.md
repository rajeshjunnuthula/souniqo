---
name: souniqo-code-patterns
description: Maintainability patterns for the SOUNIQO repo only (apps/web, apps/api, apps/worker, packages/*). Use when writing, changing or reviewing any TypeScript here - explicit return types, union types instead of boolean flags, extracted helpers, named constants, config-driven logic, shared API logic, map/filter/reduce, Pick/Omit/Partial, dependency injection.
---

# SOUNIQO code patterns

**Scope: this repository only.** These are the house rules for the personal SOUNIQO project. Do not carry them to other repositories or to work projects.

They sit on top of the strict-TypeScript standard (README "Code standards") and the camelCase naming rule. When a pattern and the surrounding code disagree, read the nearby code first and keep the module consistent, then fix the module.

Apply the patterns to new code and to code you touch. Do not mass-refactor untouched code unless asked.

## 1. Explicit return types on reusable functions

Every exported function, class method and shared helper declares its return type. Inferred types are fine for tiny local closures.

```ts
// apps/api/src/rateLimit/appThrottlerGuard.ts
export function describeWait(seconds: number): string {
  /* ... */
}
```

Why: the type becomes a contract, so a change in the body cannot silently change what callers receive.

## 2. Union types instead of several boolean flags

Model one state with one union. Booleans that can combine into impossible states (`isLoading` and `isError` both true) are a bug waiting to happen.

```ts
// apps/web/src/components/auth/loginForm.tsx
type FormStatus = 'idle' | 'pending' | 'wrongCredentials';

// apps/web/src/lib/apiStatus.ts (members carry different data)
type ApiStatus =
  { state: 'up'; checks: HealthReady['checks'] } | { state: 'unreachable' };
```

- Use discriminated unions when each state carries different data.
- Handle them with a `switch` that covers every case (the `switch-exhaustiveness-check` rule enforces it).
- One boolean for one genuine yes/no fact is fine (`isPasswordVisible`).

## 3. Extract reusable functions

- Pull logic out when it appears a second time, or when a name explains the intent better than the code does.
- Keep functions small, single-purpose, with early returns. Pure functions go in their own module so they are trivial to test (`refreshTokens.ts`, `authCookies.ts`).
- Controllers, components and guards orchestrate; they do not contain business rules.

## 4. Constants instead of repeated strings

A literal that is used three or more times, or crosses a module boundary, becomes one named constant (`as const`) or schema.

- Error codes: `apiErrorCodeSchema` in `packages/contracts` is the only list.
- Cookie names: `cookieNames(env)`; DI tokens: `apps/api/src/infra/tokens.ts`; limits: `rateLimits`.
- User-facing messages that repeat (for example "You are not logged in.") live in one place.
- Tests import the constant instead of retyping the string, so renaming is a one-line change.

## 5. Configuration-driven logic

When behaviour differs only by data, use a typed lookup table instead of an `if`/`else` chain, so a new case is a new row.

```ts
// apps/api/src/rateLimit/rateLimits.ts
const rateLimits = { login: { limit: 10, ttl: 60_000 } /* ... */ } as const;

// apps/api/src/common/apiExceptionFilter.ts
const byStatus: Record<number, { code: ApiErrorCode; message: string }> = {
  /* ... */
};

// apps/web/src/app/page.tsx: keyed by a union, so a missing row will not compile
const statusDisplay: Record<
  ApiStatus['state'],
  { tone: StatusTone; text: string }
> = {/* ... */};
```

- Key the table by a union type (`Record<Union, ...>`), so a missing row fails to compile.
- Only for real data. A one-off branch stays an `if`.

## 6. Extract common API logic

Cross-cutting concerns live in one place, not in every handler.

- **API:** the exception filter (error envelope), response interceptor (`{ data, meta }`), `ZodValidationPipe`, `OriginGuard`, `AuthGuard`, throttler. Controllers stay thin: validate, call a service, return data.
- A step repeated across handlers becomes a helper (for example "set the auth cookies and return the user" belongs in one function, not three copies).
- **Web:** all HTTP goes through one API client (credentials, JSON, parsing the error envelope with `apiErrorResponseSchema`, one refresh-and-retry). Pages never call `fetch` directly.
- Request and response shapes come from `packages/contracts`, never re-typed by hand.

## 7. `map`, `filter`, `reduce` appropriately

- `map` transforms, `filter` selects, `flatMap` does both for nested data, `Object.fromEntries` builds a lookup.
- `reduce` is for aggregating into a different shape (counts, totals, grouping). Do not use it to do what `map` or `filter` already do.
- Never use `map`/`filter`/`forEach` only for side effects: use `for...of`.
- `Promise.all(items.map(...))` for independent async work; `for...of` with `await` when the order or one-at-a-time matters.
- No spread inside a `reduce` accumulator (it is quadratic). Name intermediate results instead of chaining more than three steps.

## 8. `Pick`, `Omit`, `Partial`

- Derive types, do not copy them: `Pick<User, 'id' | 'displayName'>` for a function that only needs those fields (`UsersService.toPublicUser` takes exactly what it reads).
- For data that goes **out** to clients, allow-list with `Pick` (or a Zod `.pick()`). `Omit` is a deny-list: a field added later leaks silently.
- `Partial` suits update payloads. Validate them with a schema and never accept a whole `Partial<Entity>` from a client.
- Prefer Zod `.pick()`, `.omit()`, `.partial()` on schemas in `packages/contracts`: the runtime check and the type then change together.
- Name a derived type once if it is used twice. Do not nest utility types more than two deep.

## 9. Dependency injection, not tight coupling

- **API/worker:** constructor injection through Nest. Collaborators arrive as parameters, never created with `new` inside a class (value objects and errors excepted) and never imported as module-level singletons.
- Inject with a token from `infra/tokens.ts` and depend on the smallest interface the class needs (`DatabaseProbe`, `Pingable` in `healthService.ts`), so tests pass a tiny fake instead of the real client.
- **Web / plain functions:** take dependencies as parameters with a default (`getApiStatus(fetchImpl = fetch, baseUrl = ...)`).
- Reading `process.env` happens once, in the validated `Env`, and is passed in. Nothing else touches it.

## Do not over-engineer

- Three similar lines beat a wrong abstraction: extract on the second real use, not before.
- Config-driven is for data (limits, messages, status maps), not for control flow that happens once.
- Do not add an interface for a class that will only ever have one implementation and is never faked.
- A pattern is a means to readable, testable code. If applying one makes the code harder to read, say why and skip it.

## Review checklist

- [ ] Exported functions have explicit return types
- [ ] No cluster of booleans that should be one union
- [ ] No string literal repeated three or more times; tests use the shared constant
- [ ] Differences in behaviour are data in a typed table, not copy-pasted branches
- [ ] Controllers and components contain no logic that a helper, guard, pipe or client should own
- [ ] No `map`/`filter` used for side effects; no needless `reduce`
- [ ] Outgoing data is allow-listed (`Pick`), not deny-listed (`Omit`)
- [ ] Collaborators are injected; no `new Service()` inside a class
- [ ] `pnpm lint`, `pnpm typecheck` and the tests still pass; no rule was loosened
