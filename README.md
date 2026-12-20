# Interrail Planner

Trip planner for Interrail.

## What it does

- Keeps a list of places (stays, sights, food) across trips
- Builds a route from stops and train legs and works out the dates
- Counts pass travel days. Night trains count once, on the departure date
- Looks up trains, ranked by pass days used
- Flags problems: double-booked nights, tight connections, unbooked reservations, fixed dates that don't fit
- Tracks costs in any currency, converted to GBP at the rate on the day
- Splits a budget across stops
- Map, a day view for use on the trip, and a PDF of the whole trip for offline use
- Records what actually happened: trains taken, delays, places visited, daily spend
- Undo
- REST API with API keys, described at `/api/v1/openapi.json`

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

For sample data, set `SEED_PASSWORD` in `.env` and run `pnpm db:seed`, then sign in as `test@example.com`.

With Docker, `docker compose up db` starts Postgres on port 5432, matching the default `DATABASE_URL`.

`pnpm check` runs formatting, types, lint, tests, and checks for unused and duplicated code.

## Configuration

See `.env.example` for every variable. The ones you need to set:

| Variable                                                               | Value                                      |
| ---------------------------------------------------------------------- | ------------------------------------------ |
| `DATABASE_URL`                                                         | `postgres://…` or `pglite://…`             |
| `BETTER_AUTH_SECRET`                                                   | Random string, `openssl rand -base64 32`   |
| `APP_ORIGIN`, `BETTER_AUTH_URL`                                        | Public URL of the app                      |
| `ROUTING_CONTACT`                                                      | URL or email; empty turns off train lookup |
| `FILE_STORE`                                                           | `local` or `s3`                            |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | When `FILE_STORE=s3`                       |

## Deploying

One Docker image serves the API and the web app. It needs PostgreSQL 17 and runs migrations on start. Ticket files go to any S3-compatible store, such as Garage.

```bash
docker compose up --build
```

Create the first user inside the running container:

```bash
docker compose exec app node apps/server/dist/setupUser.js
```

### Coolify

`docker-compose.coolify.yml` runs the app with its own PostgreSQL. In Coolify, add a resource from this repository with the Docker Compose build pack and that file as the compose location, then set the app service's domain. Coolify generates the database password and the auth secret. Set `ROUTING_CONTACT` to turn on train lookup. Create the first user the same way as above, in the app container's terminal.

See [docs/architecture.md](docs/architecture.md) for how it fits together.

## Data

Timetables from [Transitous](https://transitous.org/sources/), maps from [OpenFreeMap](https://openfreemap.org/) and © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, place search by [Photon](https://photon.komoot.io/), exchange rates from [Frankfurter](https://frankfurter.dev/).
