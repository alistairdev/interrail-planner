# Interrail Planner

Trip planner for Interrail.

> [!NOTE]
> Work in progress. See [Status](#status).

## What it does

- Keeps a list of places (stays, sights, food) across trips
- Builds a route from stops and train legs and works out the dates
- Counts pass travel days. Night trains count once, on the departure date
- Flags problems: double-booked nights, tight connections, unbooked reservations, fixed dates that don't fit
- Tracks costs in any currency, converted to GBP at the rate on the day
- Splits a budget across stops
- Undo

## Status

- [x] Core logic: dates, money, pass days, checks, budget
- [x] Database and undo
- [ ] API and login
- [ ] Exchange rates
- [ ] Screens: library, plan, costs, map
- [ ] Train lookup
- [ ] Trip view, PDF export

## Stack

TypeScript, React + Vite, Hono on Node 22, PostgreSQL 17 with Drizzle, Temporal (polyfill), MapLibre.

```
apps/web          React app
apps/server       API, also serves the web app
packages/core     Pass days, dates, money, budget, checks (no I/O)
packages/db       Schema and migrations
packages/routing  Timetable lookup
```

## Running locally

Needs Node 22+ and pnpm (`corepack enable`). Docker is optional: set `DATABASE_URL=pglite://./.data/dev` in `.env` to use an embedded Postgres instead. Set `BETTER_AUTH_SECRET` to a random string in `.env` too.

```bash
pnpm install
cp .env.example .env
pnpm db:migrate
pnpm setup-user
pnpm dev
```

`pnpm setup-user` asks for an email, name and password. Then open http://localhost:5173.

With Docker, `docker compose up db` starts Postgres on port 5432, matching the default `DATABASE_URL`.

`pnpm check` runs formatting, types, lint, tests, and checks for unused and duplicated code.

## Configuration

| Variable           | Value                          |
| ------------------ | ------------------------------ |
| `PORT`             | `3000`                         |
| `DATABASE_URL`     | `postgres://…` or `pglite://…` |
| `ROUTING_PROVIDER` | `transitous`                   |
| `ROUTING_BASE_URL` | Transitous API                 |
| `ROUTING_CONTACT`  | Empty turns off train lookup   |

## Deploying

One Docker image serves the API and the web app. It needs a PostgreSQL 17 database; migrations run on start.

```bash
docker compose up --build
```

## Data

Timetables from [Transitous](https://transitous.org/sources/), maps from [OpenFreeMap](https://openfreemap.org/) and © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, place search by [Photon](https://photon.komoot.io/), exchange rates from [Frankfurter](https://frankfurter.dev/).
