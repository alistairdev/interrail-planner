# Architecture

## Packages

```
apps/web  ──►  apps/server  ──►  packages/db
                    │                 │
                    ├──► packages/routing
                    └──► packages/core ◄──┘
```

- `packages/core` is pure: plain data in, plain data out. No I/O, no `node:*`, no `Date`. Everything that has to be right (dates, pass days, money, checks, budget) lives here and has full test coverage.
- `packages/db` holds the Drizzle schema, migrations and a client that opens either Postgres or PGlite from `DATABASE_URL`.
- `packages/routing` is the only code that calls a timetable API.
- `apps/server` is a Hono app. Routes call the service layer, and the service layer is the only thing that writes.
- `apps/web` talks to the server only through `/api/v1`. Its types come from the server's route definitions, so they aren't written twice.

## Data

Every owned table has `id` (UUIDv7), `owner_id`, `created_at`, `updated_at`, `deleted_at` and `version`. Every query filters by owner, and a row owned by someone else is reported as not found. Deletes are soft. Trip access goes through one helper, so trip sharing can be added in one place.

The plan is a trip with ordered **stops**. Between consecutive stops is a **leg**, made of **segments** (individual trains or buses). Segments have **reservations**. Stops have **stays** and **plan items**, and both point at **places** in the library, which are shared across trips. **Costs** hold all money. **Actuals** record what happened and never change the plan.

## Time

An instant is stored as a UTC string plus the IANA zone where it happens, and is shown in that zone, never the device's. Calendar dates are `YYYY-MM-DD` strings. Both are branded types in core, so the compiler stops a date being passed where an instant is expected. All arithmetic uses Temporal.

Stop dates come from the trip start date and each stop's nights, unless a stop has a fixed date. A night train belongs to its departure date for pass purposes, and appears on every date it spans in the day view.

"Today" is the date in the zone of the stop the traveller is at.

## Pass days

A segment that uses the pass counts on its departure date in its departure zone. Several segments on one date count once. A leg with no timed segments counts as an estimate on the departure date of its stop. The validity window is assumed to run until the day before the same date next month, or the last day of that month if it has no such date. This assumption hasn't been checked against current Interrail conditions.

Only rail modes use the pass. City transport (tram, metro, funicular) is allowed as a connection in a train search but never counts.

## Money

Amounts are integer minor units plus an ISO currency code. Each cost stores its original amount, the rate used, the rate's date and source, and the GBP amount. Conversion rounds half away from zero.

Rates come from two places:

- **Fetched:** a daily fetch from Frankfurter into `fx_rates`, shared by all users.
- **Manual:** rates a user types in, stored in `manual_fx_rate`, owned and undoable.

For a given date, the newer of the user's manual rate and the fetched rate wins, and on the same date the manual rate wins. BAM is derived from EUR at the fixed peg. If there is no rate, the API answers `rate_needed` and the screen asks for one.

The budget pool is the trip total minus shared costs. It's split across stops by nights, using largest remainders so it adds up exactly. Per-stop overrides come first, and a finished stop's underspend or overspend carries forward to the stops after it.

## The full plan

`GET /api/v1/trips/:id/full` loads the trip, builds a snapshot and runs core over it, returning:

- stop dates
- pass usage and a suggested pass start date
- every check result
- the budget

The web app shows these values and never recalculates them.

## Writes and undo

Every write runs in a change set: one transaction that records the before and after of each row in `change_log`. Undo reverses the latest change set that hasn't been undone, in reverse order, as a new change set. The latest set is chosen inside the transaction while holding a lock on the user's row, so two undos at once take different sets.

Some actions write several rows in one change set: deleting a segment also removes its reservations, a place merge re-points plan items, stays and visit records, and a day spend creates a cost and an actual. One undo reverses each of these.

## Locked items

A booked leg, a booked stay or a booked reservation is locked. Changing one without `?confirm=true` runs the change in a transaction that is rolled back, and returns `409 locked` with the side effects:

- the change in pass days
- stop dates before and after
- checks added and resolved
- any free cancellation that would be lost

The screen shows these and repeats the request with `confirm=true`.

## Auth

Better Auth handles sessions (cookie) and API keys (`Authorization: Bearer irp_…`). Keys are hashed, named and either read-only or read-write. Changes made with a key are recorded under the key's name. Cookie-authenticated writes must come from `APP_ORIGIN`. Sign-up is off: the first user is created with `pnpm setup-user`.

A native app signs in with `POST /api/v1/session` and sends the returned token as `Authorization: Bearer …`. The token is an ordinary session, so it lasts 90 days from last use, shares the web's sign-in limit, and ends with `DELETE /api/v1/session`. Its writes need no Origin check, because a browser never attaches a bearer token by itself. It can't manage API keys.

## Train lookup

`RoutingProvider` has two methods: one searches stations near a point, one searches journeys. `MotisProvider` implements it for the MOTIS 2 API, which Transitous runs, so pointing it at a self-hosted MOTIS is a config change.

Responses are cached for 24 hours in Postgres. Journey searches are limited per UTC day (720 by default), and only searches that return a usable response count. With no `ROUTING_CONTACT`, lookup is off and legs are entered by hand.

## Route planning

`packages/core/src/network` holds a fixed list of cities and typical journey times. The API serves it at `/api/v1/network`, drafts a route from it at `/api/v1/network/draft-route`, and suggests a quicker stop order at `/api/v1/trips/:id/suggested-order`. None of these change the trip. An app applies a suggested order by sending it to the reorder route.

## API description

`/api/v1/openapi.json` is meant for generating clients. Every operation has an id and shared types have names. Dates and instants are plain strings, so a client doesn't convert them to its own time zone by accident. Nullable objects are described inline, because naming them would add wrapper types to generated code.

## Files

Tickets and photos go through a `FileStore` interface, either a local folder or any S3-compatible store. Uploads are capped at 15 MB before the body is read. The first bytes must match the declared type, and files are stored under random keys. Downloads go only to the owner and are sent with `nosniff`.

## Web app

Screens get data through a `DataSource` interface, and TanStack Query hooks sit on top of it. The only implementation today calls the API. The interface exists so an offline or native client can provide its own.
