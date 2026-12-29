# ProDesk

A platform for independent professionals: appointment schedule, clients and enrollments,
and who has paid and who has not. The core is domain-neutral; AI features come later as optional modules.

Project rules: see [CLAUDE.md](CLAUDE.md).

## Prerequisites
- Python 3.12
- Docker Desktop

## Run locally (without Docker)
```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
uvicorn app.main:app --reload
```
Open http://127.0.0.1:8000/health.

## Run with Docker Compose
```powershell
Copy-Item .env.example .env   # then set your own password in .env
docker compose up --build -d
docker compose ps             # api and db should be "healthy"
Invoke-RestMethod http://localhost:8000/health
docker compose down
```

## Tests
```powershell
cd backend
pytest
```
CI runs the same tests on every push and pull request (GitHub Actions).
