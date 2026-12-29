# Step 1: accounts and authentication

Goal: a professional can register, log in and read their own account. The mechanism that
scopes every request to one account is built and tested here. The first scoped business
table (clients) arrives in step 2.

## Scope
- Database layer: SQLAlchemy 2.0 (explicit `db.add`), Alembic with a first migration,
  settings read from environment variables.
- Tables:
  - `accounts` (id, name, created_at): one account = one professional's workspace.
  - `users` (id, account_id, email, password_hash, created_at): email is unique and stored
    in lowercase. One user per account for now; the model allows more later.
- Endpoints:
  - `POST /auth/register`: creates an account and its user.
  - `POST /auth/login`: returns an access token.
  - `GET /me`: returns the current user and their account.
- Passwords are hashed with argon2id. They are never stored or logged in clear.
  Minimum length: 10 characters.
- Access token: JWT signed with `SECRET_KEY` from the environment (at least 32 random
  bytes), expires after 30 minutes, contains the user id and the account id.
- A reusable dependency `get_current_account` is the only way a route obtains the account.
  No route ever accepts an account id from the client.

## Rules
- Login failures always return the same generic message ("Invalid credentials"), whether
  the email is unknown or the password is wrong.
- Error responses are generic; details go to logs only. Never log passwords or tokens.
- Timestamps are stored in UTC.

## Tests
- No external network. Tests run against a real PostgreSQL (the compose `db` service
  locally, a service container in GitHub Actions).
- Cover: register ok, duplicate email, weak password, login ok / wrong password / unknown
  email, `/me` with a valid token, missing token, tampered token, expired token, and two
  accounts that each see only their own data.

## Out of scope (later)
Refresh tokens, password reset, email verification, rate limiting, roles, frontend.

## Deliverables
Migration, updated `.env.example` (fake `SECRET_KEY` placeholder), updated README,
CI updated with a PostgreSQL service.