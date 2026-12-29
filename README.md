# ProDesk

A platform for independent professionals: appointment schedule, clients and enrollments,
and who has paid and who has not. The core is domain-neutral; AI features come later as optional modules.

Project rules: see [CLAUDE.md](CLAUDE.md).

## Prerequisites
- Python 3.12
- Docker Desktop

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
| `POST /appointments` | Create an appointment: `starts_at`, `ends_at`, optional `title`, `service_id`, `note` |
| `GET /appointments?from=...&to=...` | List the appointments that overlap a period of at most 92 days, by start time: `limit`, `offset`, `include_cancelled` |
| `GET /appointments/{id}` | Read one appointment with its attendees |
| `PATCH /appointments/{id}` | Change only the fields sent; `null` clears an optional field |
| `POST /appointments/{id}/cancel`, `POST /appointments/{id}/uncancel` | Cancel, or schedule again |
| `POST /appointments/{id}/attendees` | Add a client: `client_id` (200 instead of 201 if already added) |
| `PATCH /appointments/{id}/attendees/{client_id}` | Set `attendance`: `expected`, `present` or `absent` |
| `DELETE /appointments/{id}/attendees/{client_id}` | Remove an attendee whose attendance is `expected` |

Every client, service and appointment route requires the token and works only on the
current account. A record of another account answers 404, like one that does not exist.
Clients, services and appointments are never deleted: archive or cancel them instead.

A request that the current state forbids answers 409: changing a cancelled appointment,
using an archived client or service, removing an attendee whose attendance is recorded,
or adding more than 200 attendees.

Times must include a timezone (`2026-03-10T10:00:00+02:00`) and are returned in UTC
(`2026-03-10T08:00:00Z`). In a URL, use the `Z` form or encode `+` as `%2B`.
An appointment lasts at most 24 hours. One that ends exactly at `from`, or starts exactly
at `to`, is not listed.

Prices are whole numbers of agorot (1 ILS = 100 agorot): 150 ILS is `15000`.

**Do not put sensitive data in `title` or `note`**: no health information, identity numbers or other
private details. Clients may be minors; keep only what you need to run your schedule.

```powershell
$body = @{ account_name="Demo Studio"; email="demo@example.com"; password="demo-password-123" } | ConvertTo-Json
Invoke-RestMethod http://localhost:8000/auth/register -Method Post -ContentType application/json -Body $body

$login = @{ email="demo@example.com"; password="demo-password-123" } | ConvertTo-Json
$token = (Invoke-RestMethod http://localhost:8000/auth/login -Method Post -ContentType application/json -Body $login).access_token
Invoke-RestMethod http://localhost:8000/me -Headers @{ Authorization = "Bearer $token" }

$service = @{ name="Demo lesson"; default_price_agorot=15000 } | ConvertTo-Json
Invoke-RestMethod http://localhost:8000/services -Method Post -ContentType application/json -Body $service -Headers @{ Authorization = "Bearer $token" }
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
- Refresh tokens
- Password reset
