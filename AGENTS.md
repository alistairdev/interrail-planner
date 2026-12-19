# AGENTS.md

Notes for anyone, human or coding agent, changing this repo.

## Layout

```
apps/web          React + Vite. Talks to the server only through /api/v1.
apps/server       Hono API. Auth, routes, service layer. Serves the built web app.
packages/core     Pure logic: dates, money, pass days, checks, budget.
packages/db       Drizzle schema, migrations, database client.
packages/routing  Timetable lookup behind one interface.
```

## Commands

```bash
pnpm install
pnpm check          # format, types, lint, tests, unused code, duplicates
pnpm build
pnpm db:generate    # after changing packages/db/src/schema.ts
pnpm db:migrate
pnpm db:seed
```

`DATABASE_URL=pglite://memory` or `pglite://./.data/dev` runs against an embedded Postgres, so no database server is needed for tests or local work.

## Rules

These are enforced by lint and tests where possible. Don't work around a rule; change it in the open if it's wrong.

- `packages/core` has no I/O and imports nothing from the other packages or `node:*`. Plain data in, plain data out.
- No `Date` for trip logic. Use Temporal (`@js-temporal/polyfill`). A moment is a UTC instant string plus the IANA zone where it happens. Show it in that zone, never the device's.
- Money is integer minor units plus a currency code. Never floats.
- IDs are UUIDv7, and may be created by the client.
- Every record has an `owner_id`. Every query filters by it. Another user's record looks the same as a missing one.
- Every write goes through the service layer, which records it in `change_log` so it can be undone.
- Only `packages/routing` calls a timetable API.
- No secrets in the repo. Configuration comes from env vars, listed in `.env.example`.

## Code

- Strict TypeScript. No `any`, no type assertions outside tests, no `eslint-disable` or `@ts-ignore`.
- Search for an existing helper before writing a new one. `pnpm check` fails on duplicated blocks and unused exports.
- Small functions with clear names. Comments explain why, not what.

## Tests

- Vitest, next to the code as `*.test.ts`.
- `packages/core` needs 100% coverage. Write its tests first.
- Test behaviour, not implementation. No tests that only exist to raise coverage.
- No real trip data or personal details in tests, fixtures or seed data.

## Before you finish

`pnpm check` passes, and any schema change has a generated migration.
