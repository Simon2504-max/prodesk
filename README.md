# ProDesk

A platform for independent professionals: appointment schedule, clients and enrollments,
and who has paid and who has not. The core is domain-neutral; AI features come later as optional modules.

Project rules: see [CLAUDE.md](CLAUDE.md).

## Prerequisites
- Python 3.12
- Docker Desktop
- Node.js 24 (24.15 or later), for the web application

## Set up
```powershell
Copy-Item .env.example .env
py -3.12 -c "import secrets; print(secrets.token_urlsafe(32))"
```
In `.env`, set your own `POSTGRES_PASSWORD` and paste the generated value as `SECRET_KEY`.
Docker Compose and the API refuse to start without a `SECRET_KEY`.

## Run with Docker Compose
```powershell
docker compose build api
docker compose run --rm api alembic upgrade head   # create or update the tables
docker compose up -d --wait
Invoke-RestMethod http://localhost:8000/health
docker compose down
```
Migrations never run by themselves: repeat the `alembic upgrade head` line after each update.

## Run the API without Docker
The database still runs in Docker.
```powershell
docker compose stop api                            # frees port 8000
docker compose up -d --wait db
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
alembic upgrade head
uvicorn app.main:app --reload
```
Interactive documentation: http://127.0.0.1:8000/docs.

## Web application
A React application in Hebrew, right-to-left, in `frontend/`. The API must be running, and
must allow the address of the web application: `.env` needs this line (then run
`docker compose up -d --wait` again).
```
CORS_ORIGINS=http://localhost:5173
```
```powershell
cd frontend
npm ci
npm run dev
```
Open http://localhost:5173 (not `127.0.0.1`: the API allows this exact address).

Screens: home, clients and services (list, create, edit, archive and restore), the agenda
(week view, sessions, attendance), and payments (who owes what, charges, payments received). The
home link comes first in the navigation of every screen after login. Prices are typed in shekels
and sent as whole agorot.
After an update, rebuild the API (`docker compose build api`, then `docker compose up -d --wait`):
the screens need the fields of the same version, and with an older API the browser also refuses to
save edits or to remove an attendee.

Every session needs a service, because a session without one can never be charged. For a group
activity such as a workshop, create a service with its price: the price is per participant. The title
is optional: without one, the session is called like its service, even after the service is renamed.
Sessions saved before this rule stay in the agenda, and editing one requires choosing a service.
**This creates a charge** for each participant who is not marked absent (nor archived) when the
service has a price: check first that you did not already charge them by hand.

The agenda week starts on Sunday, and a session is shown on the day it starts. Times are typed
and read in Israel time, whatever the time zone of the computer, and sent in UTC. Tick "ends the
next day" for a session that ends after midnight. A time that does not exist, when summer time
starts, is refused. When an hour repeats, at the start of winter time, its first occurrence is
used. The browser decides how the date and time fields look (24 hours or AM/PM).

The agenda shows the time, the title and up to three participants of each session, then how many
others there are.

Deleting a session is for good: it disappears from the agenda, and its unpaid automatic charges are
voided. When something was already paid for it, the screen names the amount before asking. The paid
charges stay, with a note asking to review them.

The payments screen separates what is due now (today or earlier in Israel, or without a due date)
from what is upcoming (due later), which nobody owes yet. The charges of a client are separated in
the same way.
It starts with three totals: due now, the part of it that is late, and what is expected later. They
always cover every client in the list, even during a search by name. Then comes one row per client
with a charge: the largest late amount first, then the largest amount due now, then by name. A dash
means zero. Voiding a charge or a payment cannot be
undone, so the screen asks first; a charge can be voided once its payments are void. A payment is
dated today in Israel at the latest. If the connection is lost while a payment is being sent, it may
have been recorded: check the list of payments before trying again.

If Windows Smart App Control blocks the tools, run them in a container instead, from the
repository root:
```powershell
docker compose --profile frontend up web
docker compose exec web npm test                   # in another terminal
```
The development server must never be reachable from the network: do not run Vite with
`--host` on your computer. The container publishes its port on `127.0.0.1` only.

`VITE_API_URL` sets the API address (`http://localhost:8000` by default). Everything in a
`VITE_*` variable is public: never put a secret there.

Checks, also run by CI: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and
`npm run check:css` (refuses `left` and `right` in CSS). Visible texts live in
`frontend/src/i18n/he.ts`. Colors, spacing and radii live in `frontend/src/tokens.css`; a test
checks that text stays readable on each background. The same file enlarges the shekel sign to
the height of the digits, using Segoe UI or Arial from the device; without them, the sign keeps
its usual size.

**Development limitation:** the access token is kept in `sessionStorage`, where any script
running in the page could read it, and the user logs in again after 30 minutes. Refresh
tokens and safer storage are required before real users.

## API
| Endpoint | Purpose |
|---|---|
| `POST /auth/register` | Create an account and its user |
| `POST /auth/login` | Get an access token, valid for 30 minutes |
| `GET /me` | Current user and account (requires the token) |
| `POST /clients` | Create a client: `name`, optional `phone`, `email`, `note` |
| `GET /clients` | List clients by name: `limit` (50 by default, 100 at most), `offset`, `include_archived` |
| `GET /clients/{id}` | Read one client |
| `PATCH /clients/{id}` | Change only the fields sent; `null` clears an optional field |
| `POST /clients/{id}/archive`, `POST /clients/{id}/unarchive` | Hide from the default list, or show again |
| `/services` | Same operations; fields: `name`, `default_price_agorot` |
| `POST /appointments` | Create an appointment: `service_id`, `starts_at`, `ends_at`, optional `title`, `note` |
| `GET /appointments?from=...&to=...` | List the appointments that overlap a period of at most 92 days, by start time, each with its `attendees`: `limit`, `offset`, `include_cancelled`; never the deleted ones |
| `GET /appointments/{id}` | Read one appointment with its attendees; `charge_id` is the active automatic charge of each, and `paid_agorot` what was paid on all the active charges of the appointment |
| `PATCH /appointments/{id}` | Change only the fields sent; `null` clears `title` or `note`, never `service_id` |
| `DELETE /appointments/{id}` | Delete for good (204); its automatic charges without a payment are voided |
| `POST /appointments/{id}/cancel`, `POST /appointments/{id}/uncancel` | Cancel, or schedule again; the web application no longer uses them |
| `POST /appointments/{id}/attendees` | Add a client: `client_id` (200 instead of 201 if already added); creates the automatic charge |
| `PATCH /appointments/{id}/attendees/{client_id}` | Set `attendance`: `expected`, `present` or `absent` |
| `DELETE /appointments/{id}/attendees/{client_id}` | Remove an attendee whose attendance is `expected` |
| `POST /charges` | Record what a client owes: `client_id`, `description`, `amount_agorot`, optional `service_id`, `appointment_id`, `due_date`, `period_start`, `period_end` |
| `GET /charges` | List charges by due date: `limit`, `offset`, `client_id`, `payment_status`, `overdue=true`, `due_from`, `due_to`, `include_void` |
| `GET /charges/{id}` | Read one charge with its payments, most recent `paid_on` first |
| `PATCH /charges/{id}` | Change `description`, `amount_agorot`, `due_date` or the period; `null` clears a date |
| `POST /charges/{id}/void` | Void a charge that has no active payment |
| `POST /charges/{id}/payments` | Record a payment, partial or full: `amount_agorot`, `paid_on`, optional `method`, `note` |
| `POST /payments/{id}/void` | Void a payment: it no longer counts |
| `GET /balances` | Totals per client, most overdue first: `limit`, `offset`, `only_unpaid` |

Every client, service, appointment, charge, payment and balance route requires the token and works only on the
current account. A record of another account answers 404, like one that does not exist.
These records are never erased: archive clients and services, delete appointments, void
charges and payments. A deleted appointment is only marked as such, so that payments stay
traceable; from then on, every request about it answers 404 and it cannot be restored.

A request that the current state forbids answers 409: changing a cancelled appointment,
using an archived client or service, removing an attendee whose attendance is recorded,
adding more than 200 attendees, paying more than what remains, lowering a charge below
what is already paid, voiding a charge that has active payments, or changing or paying a
void charge.

Times must include a timezone (`2026-03-10T10:00:00+02:00`) and are returned in UTC
(`2026-03-10T08:00:00Z`). In a URL, use the `Z` form or encode `+` as `%2B`.
Every appointment has a `service_name` and a `display_title`: the title, or else the name of the
service. Both can be null for an appointment saved before the service was required. Changing such an
appointment answers 422 until a `service_id` is sent.
An appointment lasts at most 24 hours. One that ends exactly at `from`, or starts exactly
at `to`, is not listed.

Prices and amounts are whole numbers of agorot (1 ILS = 100 agorot): 150 ILS is `15000`.

### Charges, payments and balances
ProDesk only records the payments you say you received; it never processes one.
- **Monthly fee**: a charge with `period_start`, `period_end` and a `due_date`.
- **Per-session fee**: a charge with an `appointment_id`.
- **Anything else**: a `description` and an amount.

Each charge shows `paid_agorot`, `remaining_agorot` and `payment_status`: a `15000` charge
with a `7500` payment is `partial`, then `paid` once nothing remains, and `unpaid` before any
payment. It is `overdue` from the day after its `due_date`, Israel time, while something remains.
It is `upcoming` while its `due_date` is after today, whatever is paid. `appointment_deleted` tells
that its appointment was deleted: review the charge if it is still active.

In a balance, `due_now_agorot` and `upcoming_agorot` add up to `remaining_agorot`, and
`overdue_agorot` is a part of `due_now_agorot`. A charge without a due date is due now.

Dates are written `2026-01-31`. `paid_on` is at most tomorrow (UTC). `due_from` and `due_to`
are both included, and leave out charges without a due date. Void charges and payments never
count in balances.

#### Automatic charges
Adding a client to an appointment whose service has a price creates the charge (`source` is
`auto`): the service's name and price at that moment, due on the day of the appointment in
Israel. These charges then follow the bookings, in the same database transaction:
- Marking the client absent, removing the client, cancelling or deleting the appointment, or changing to
  a service without a price voids the charge. Coming back from any of these, except a deletion,
  creates a new one.
- Choosing the service of an old appointment that had none creates the charges.
- A new service changes the service, description and amount. A new date changes only the due date,
  so an amount edited by hand stays.
- **A charge with an active payment is never voided or changed**: review it yourself.
- A charge voided by hand does not come back when the client is marked present or the appointment
  moves. It does after absent then present, or after cancelling and uncancelling.
- An archived client never gets a new automatic charge. Manual charges are never touched, and do
  not prevent the automatic one.

Bookings made before this feature get no charge. Downgrading migration 0005 keeps every charge,
but the automatic ones become manual for good and stop following the bookings.

Migration 0006 marks the appointments that were already cancelled as deleted. Downgrading it keeps
every deleted appointment, as a cancelled one.

### Sensitive data
**Do not put sensitive data in `title`, `description`, `note` or `method`**: no card, bank account or
identity numbers, no health information or other private details. Clients may be minors; keep only
what you need to run your schedule and record payments.

### Example
```powershell
$body = @{ account_name="Demo Studio"; email="demo@example.com"; password="demo-password-123" } | ConvertTo-Json
Invoke-RestMethod http://localhost:8000/auth/register -Method Post -ContentType application/json -Body $body

$login = @{ email="demo@example.com"; password="demo-password-123" } | ConvertTo-Json
$token = (Invoke-RestMethod http://localhost:8000/auth/login -Method Post -ContentType application/json -Body $login).access_token
Invoke-RestMethod http://localhost:8000/me -Headers @{ Authorization = "Bearer $token" }

$service = @{ name="Demo lesson"; default_price_agorot=15000 } | ConvertTo-Json
Invoke-RestMethod http://localhost:8000/services -Method Post -ContentType application/json -Body $service -Headers @{ Authorization = "Bearer $token" }

$client = @{ name="Dana Demo" } | ConvertTo-Json
$clientId = (Invoke-RestMethod http://localhost:8000/clients -Method Post -ContentType application/json -Body $client -Headers @{ Authorization = "Bearer $token" }).id
$charge = @{ client_id=$clientId; description="January"; amount_agorot=15000; due_date="2026-01-10" } | ConvertTo-Json
$chargeId = (Invoke-RestMethod http://localhost:8000/charges -Method Post -ContentType application/json -Body $charge -Headers @{ Authorization = "Bearer $token" }).id
$payment = @{ amount_agorot=7500; paid_on="2026-01-10"; method="cash" } | ConvertTo-Json
Invoke-RestMethod "http://localhost:8000/charges/$chargeId/payments" -Method Post -ContentType application/json -Body $payment -Headers @{ Authorization = "Bearer $token" }
Invoke-RestMethod http://localhost:8000/balances -Headers @{ Authorization = "Bearer $token" }
```

## Tests
Tests need the PostgreSQL container. They use a separate database, `<POSTGRES_DB>_test`,
created automatically; your development data is never touched.
```powershell
docker compose up -d --wait db
cd backend
.\.venv\Scripts\Activate.ps1
pytest
```
If Windows Smart App Control blocks the PostgreSQL driver ("DLL load failed while importing pq"),
run the tests in a Linux container instead, from the repository root:
```powershell
docker compose build api
docker compose run --rm --user root -v "${PWD}/backend:/src:ro" -w /src api sh -c "pip install -q --root-user-action=ignore -r requirements-dev.txt && python -m pytest -p no:cacheprovider"
```
The same block affects "Run the API without Docker"; use Docker Compose in that case.

CI runs the same tests on every push and pull request (GitHub Actions).

## Follow-ups
- Login rate limiting
- Refresh tokens and safer token storage in the browser
- Password reset
