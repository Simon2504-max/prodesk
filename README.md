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

```powershell
$body = @{ account_name="Demo Studio"; email="demo@example.com"; password="demo-password-123" } | ConvertTo-Json
Invoke-RestMethod http://localhost:8000/auth/register -Method Post -ContentType application/json -Body $body

$login = @{ email="demo@example.com"; password="demo-password-123" } | ConvertTo-Json
$token = (Invoke-RestMethod http://localhost:8000/auth/login -Method Post -ContentType application/json -Body $login).access_token
Invoke-RestMethod http://localhost:8000/me -Headers @{ Authorization = "Bearer $token" }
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
