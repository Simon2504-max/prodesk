# ProDesk: project rules

ProDesk is a general platform for independent professionals: schedule of appointments,
clients and enrollments, who has paid and who has not. The core is domain-neutral so it
can later be extended to any profession. AI features come last and are optional modules.

## Hard rules
- This repository is PUBLIC. Never commit secrets or real personal data.
- The product stores personal data about clients (and sometimes minors). Collect the strict
  minimum. No health data, no photos, no identity numbers.
- Use only fictional demo data in seeds and tests.
- API keys and passwords live only in environment variables. `.env` is git-ignored;
  only `.env.example` (with fake values) is committed.
- Tests never call the network. Use fakes for external services.
- Code, comments, commit messages and docs are in English. The user interface is
  translatable (i18n): Hebrew is the primary language, with right-to-left support.
- Commit messages follow Conventional Commits (feat:, fix:, test:, chore:, docs:).

## Architecture rules
- Multi-tenant: every business table has an `account_id`. Every query is scoped to the
  current account. Tests must prove that one account can never read or change another's data.
- The core uses neutral vocabulary (account, client, service, appointment, enrollment,
  charge, payment). Profession-specific wording lives in configuration, never in the code.
- Keep the core small (YAGNI). Extend through custom fields (JSONB) and separate modules.

## Money and time
- Money is stored as integer agorot (1 ILS = 100 agorot). Never use floats for money.
- Store datetimes in UTC; display them in Asia/Jerusalem.

## Workflow
- Plan first: propose a plan and wait for approval before writing code.
- One small step at a time; each step ends with passing tests and a commit.
- Work on a feature branch, never directly on `main`; merge through a pull request.
- Never run destructive commands (reset --hard, force push, deleting files) without asking.

## Stack
- Backend: Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0 (explicit `db.add`), Alembic.
- Database: PostgreSQL (Docker Compose).
- Frontend: React + Vite with i18n (later steps).
- Tests: pytest. CI: GitHub Actions.

## Conventions
- Error responses use generic messages; details go to logs only.
- Business rules (payment status, allowed state transitions) live in one tested module,
  not in route handlers.
- Pin dependency versions.