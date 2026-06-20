# Gatekeeper

An events ticketing and door check-in API built for the way nights out actually
work in Lagos, Accra, Nairobi and Ibadan: an organizer puts on a rooftop
session, a handful of promoters move the tickets and take a cut, buyers pay over
the phone, and at 11pm a bouncer with a torch and a flaky network has to decide
who walks in. Gatekeeper is the backend for that whole loop.

It is a focused reference implementation, not a SaaS. There is no front end and
no real payment processor wired in. What it does have is the part that is easy
to get subtly wrong: oversell-proof inventory, money handled in integer kobo,
commission that reconciles to the kobo, and tickets that a door can verify
offline without trusting the database or the network.

## The problem it solves

Door fraud and oversell are the two ways a ticketed night loses money.

- **Oversell** happens when two sales claim the last seat at the same time.
  Gatekeeper claims inventory inside a transaction with a conditional `UPDATE`
  that only succeeds while stock remains, so concurrent payments cannot both
  win the same seat.
- **Door fraud** happens when someone edits a ticket id, screenshots a friend's
  QR, or walks in twice. Gatekeeper signs every ticket with HMAC-SHA256, so a
  forged or edited code is rejected before a single row is read, and check-in is
  an idempotent state transition so the same code never counts twice.

## Features

- Organizer auth (JWT) with role-based access: `ORGANIZER`, `REP`, `DOOR_STAFF`.
- Events with lifecycle (`DRAFT -> PUBLISHED -> CLOSED`) and multiple ticket
  tiers (Regular / VIP / Table, etc.).
- Promoter (rep) accounts with per-rep commission and an attributed sales code.
- Public buyer checkout: place a `PENDING` order, then confirm payment to issue
  tickets. Inventory is checked on order and claimed atomically on payment.
- Tamper-proof, offline-verifiable QR ticket codes (HMAC-SHA256).
- Idempotent door check-in: `200 ADMITTED`, `409 ALREADY_CHECKED_IN`,
  `422` for void/invalid/forged.
- Per-event analytics (sell-through per tier, gross revenue, paid vs pending,
  check-in rate) and a ranked rep leaderboard with commission.

## Architecture

```
src/
  index.ts            bootstrap (listen + graceful shutdown)
  app.ts              createApp() — assembled Express app, used by tests too
  env.ts              Zod-validated environment
  prisma.ts           PrismaClient singleton
  logger.ts           pino logger
  middleware/
    auth.ts           verifyJwt + requireRole
    error.ts          AppError + the global error handler
    validate.ts       Zod request validation + asyncHandler
  lib/                pure functions, no IO, unit-tested to the edge cases
    inventory.ts      oversell guard
    pricing.ts        order totals in kobo
    commission.ts     rep payouts + leaderboard ranking
    qr.ts             HMAC ticket signing and verification
    checkin.ts        idempotent check-in decision
    slug.ts           event slug generation
  modules/<domain>/   routes.ts + service.ts + schema.ts per domain
prisma/
  schema.prisma       data model
  seed.ts             a realistic Ibadan rooftop event with rich data
tests/
  unit/               pure-logic tests, no database, always green
  integration/        supertest against createApp() + real Postgres
```

The split that matters: every decision worth getting right (can we sell this,
what is the total, what does the rep earn, is this code genuine, does this scan
admit) lives in `src/lib` as a pure function with no database or HTTP. The
service layer orchestrates Prisma and transactions around those decisions, and
the route layer is thin glue. That is why the unit suite can cover the hard
parts exhaustively without a database.

## Data model

| Model        | Notes                                                                 |
|--------------|-----------------------------------------------------------------------|
| `User`       | `email`, `passwordHash` (bcrypt), `role`                              |
| `Event`      | `slug` unique, `status` lifecycle                                    |
| `TicketType` | a tier on an event; `priceKobo`, `quantityTotal`, `quantitySold`     |
| `Rep`        | promoter; unique `code`, `commissionPct`                             |
| `Order`      | buyer info, optional `repId`, `totalKobo`, `status`                  |
| `OrderItem`  | line item: `ticketTypeId`, `quantity`, `unitPriceKobo`              |
| `Ticket`     | one issued seat; `code` (signed), `status`, `checkedInAt`           |

All money is stored as integer **kobo** (1 naira = 100 kobo) so there is no
floating-point money anywhere in the system.

## Endpoints

| Method | Path                                  | Auth         | Purpose                                  |
|--------|---------------------------------------|--------------|------------------------------------------|
| GET    | `/api/health`                         | public       | liveness                                 |
| POST   | `/api/auth/register`                  | public       | register an organizer                    |
| POST   | `/api/auth/login`                     | public       | log in, get a JWT                        |
| GET    | `/api/events`                         | public       | list events                              |
| POST   | `/api/events`                         | ORGANIZER    | create an event                          |
| GET    | `/api/events/:id`                     | public       | event with tiers                         |
| PATCH  | `/api/events/:id`                     | ORGANIZER    | publish / close                          |
| POST   | `/api/events/:id/ticket-types`        | ORGANIZER    | add a ticket tier                        |
| GET    | `/api/events/:id/analytics`           | public       | sales analytics                          |
| GET    | `/api/events/:id/reps/leaderboard`    | public       | ranked rep leaderboard                   |
| GET    | `/api/reps`                           | ORGANIZER    | list reps                                |
| POST   | `/api/reps`                           | ORGANIZER    | create a rep                             |
| POST   | `/api/orders`                         | public       | place a `PENDING` order                  |
| GET    | `/api/orders/:id`                     | public       | order with items + tickets               |
| POST   | `/api/orders/:id/pay`                 | public*      | confirm payment, issue tickets           |
| POST   | `/api/checkin`                        | DOOR_STAFF   | check a guest in                         |

\* `POST /api/orders/:id/pay` is left unauthenticated on purpose: in production
this is the landing point for a payment-provider webhook (e.g. Paystack), which
carries a provider signature rather than a user JWT. A real deployment would
verify that signature here. The full OpenAPI description is in
[`openapi.yaml`](./openapi.yaml).

## Auth and roles

Login returns a JWT carrying the user id, email, and role. Protected routes use
two middlewares: `verifyJwt` populates `req.user`, and `requireRole(...)` gates
the action. `ORGANIZER` accounts self-register; `REP` and `DOOR_STAFF` accounts
are provisioned by an organizer out of band (the seed creates a door-staff
login for you).

## QR and check-in design (the highlight)

A ticket `code` is the QR payload printed on the guest's ticket. It is built as:

```
base64url(JSON{ ticketId, orderId }) . base64url(HMAC-SHA256(payload, QR_SECRET))
```

Two properties fall out of this:

1. **Tamper-proof.** Verification recomputes the HMAC and compares it in
   constant time. Editing the ticket id, forging a signature, or minting a code
   under a different secret all fail the signature check before any database
   lookup. See `src/lib/qr.ts` and its unit tests.

2. **Idempotent admission.** Check-in is modelled as a pure state transition
   (`src/lib/checkin.ts`): a `VALID` ticket is `ADMITTED` and flips to
   `CHECKED_IN`; a second scan returns `ALREADY_CHECKED_IN` and records nothing;
   a `VOID` ticket is `REJECTED_VOID`. The service persists this with a
   conditional update guarded on the current status, so even two simultaneous
   scans of the same code admit the guest exactly once.

This is what lets the door work on a bad network: a code can be verified for
authenticity entirely offline, and the only thing that needs the database is
recording that the guest came in.

## Run locally

Requirements: Node 20+, Docker (for Postgres).

```bash
cp .env.example .env          # adjust secrets if you like
npm install
docker compose up -d          # Postgres 16 on host port 55433
npm run prisma:generate
npm run db:push               # create tables
npm run db:seed               # load the Ibadan rooftop event
npm run dev                   # http://localhost:4000
```

Seeded logins (password `password123`):

- `organizer@gatekeeper.test` — ORGANIZER
- `door@gatekeeper.test` — DOOR_STAFF

Seeded rep codes: `TOBI10`, `AMAKA15`, `SPINALL08`.

## Test

```bash
npm run test:unit         # pure logic, no database, always green
npm run test:integration  # supertest + real Postgres (uses gatekeeper_test DB)
npm test                  # both
```

The unit suite needs nothing but Node. The integration suite spins up its own
`gatekeeper_test` database on the docker-compose Postgres, pushes the schema,
and truncates between cases, so it never touches your dev data.

## Example flow (curl)

```bash
BASE=http://localhost:4000

# 1. Register an organizer and capture the token.
TOKEN=$(curl -s -X POST $BASE/api/auth/register \
  -H 'content-type: application/json' \
  -d '{"email":"me@club.ng","password":"password123"}' | jq -r .token)

# 2. Create an event and a Regular tier (250 seats at N5,000).
EVENT=$(curl -s -X POST $BASE/api/events \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"name":"Friday Rooftop Sessions","venueName":"Lime On The Roof","city":"Ibadan","startsAt":"2026-07-03T20:00:00+01:00"}' | jq -r .id)

TIER=$(curl -s -X POST $BASE/api/events/$EVENT/ticket-types \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"name":"Regular","priceKobo":500000,"quantityTotal":250}' | jq -r .id)

# 3. Publish it so it goes on sale.
curl -s -X PATCH $BASE/api/events/$EVENT \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"status":"PUBLISHED"}' > /dev/null

# 4. A buyer places an order (no auth needed).
ORDER=$(curl -s -X POST $BASE/api/orders \
  -H 'content-type: application/json' \
  -d "{\"eventId\":\"$EVENT\",\"buyerName\":\"Chidinma Okafor\",\"buyerPhone\":\"+2348012345678\",\"items\":[{\"ticketTypeId\":\"$TIER\",\"quantity\":2}]}" | jq -r .id)

# 5. Payment clears -> tickets are issued with signed codes.
CODE=$(curl -s -X POST $BASE/api/orders/$ORDER/pay | jq -r '.tickets[0].code')

# 6. At the door, a DOOR_STAFF token checks the guest in (200 ADMITTED).
#    Scan the same code again and you get 409 ALREADY_CHECKED_IN.
curl -s -X POST $BASE/api/checkin \
  -H "authorization: Bearer $DOOR_TOKEN" -H 'content-type: application/json' \
  -d "{\"code\":\"$CODE\"}"
```

## Tech notes

- **TypeScript (strict, ESM/NodeNext)**, Express 4, Prisma + PostgreSQL.
- **Zod** validates and types every request body, query, and param; failures
  become a structured `400`.
- **Errors** are a single `AppError` type with a status and code, rendered by
  one global handler, so the API speaks one consistent error shape.
- **pino** for structured logs, **helmet** and **cors** on by default.
- **Vitest + supertest** for tests. `createApp()` has no `listen`, so the
  integration suite mounts the real app in-process.
- `npm audit` flags advisories in the dev-only Vitest/Vite/esbuild toolchain.
  These do not ship in the runtime image (`npm prune --omit=dev` in the
  Dockerfile) and were left rather than forcing a breaking major bump of the
  test runner.

## License

MIT, Don Anthony Emmanuel. See [LICENSE](./LICENSE).
