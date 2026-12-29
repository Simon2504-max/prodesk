# Step 2: clients and services

## Goal
A professional can manage their own clients and services. Every route is scoped to the current account. Write isolation between accounts is proven by tests (the step-1 tests only proved read isolation).

## Scope
- Alembic migration 0002 with two tables, both carrying `account_id`:
  - `clients(id, account_id, name, phone, email, note, archived_at, created_at, updated_at)`
  - `services(id, account_id, name, default_price_agorot, archived_at, created_at, updated_at)`
- For each of `/clients` and `/services`:
  - `POST /` create
  - `GET /` list (active only by default; `?include_archived=true` to include archived; `limit` default 50, max 100; `offset`; ordered by name)
  - `GET /{id}` read one
  - `PATCH /{id}` partial update
  - `POST /{id}/archive` and `POST /{id}/unarchive`
- The account always comes from `get_current_account`. No route accepts an account id from the client, and a request body containing unknown fields (such as `account_id`) is rejected.
- No hard delete. Archiving hides a record from the default list but keeps it, so past payments keep their history.

## Rules
- Client: `name` 1 to 100 characters (trimmed, required); `phone` optional, max 30 characters, only digits, spaces and `+ - ( )`; `email` optional, valid, stored lowercase; `note` optional, max 500 characters.
- Service: `name` 1 to 100 characters (trimmed, required); `default_price_agorot` integer from 0 to 10,000,000. Money is always an integer number of agorot (1 ILS = 100 agorot), never a float.
- Two clients (or services) may share a name; ids identify them.
- A record that belongs to another account answers 404, exactly like a record that does not exist (never 403), so ids cannot be used to discover other accounts' data.
- Data minimization: no other personal fields (no birth date, identity number, health data, photo). Clients may be minors. The README tells users not to put sensitive data in `note`.
- Timestamps are timezone-aware UTC. `updated_at` changes on every update.
- Error responses stay generic; 422 responses never echo the submitted values.

## Tests
- Create, list, read, update, archive and unarchive for both resources.
- Validation: empty or too long name, bad phone, bad email, negative or too large price, unknown fields, wrong types.
- Missing, invalid or expired token gives 401 on every route.
- Write isolation (two accounts, A and B): A cannot read, update, archive or unarchive B's client or service (all 404); A's list never contains B's records; an `account_id` in a request body is rejected; B's records are unchanged after every attempt by A.
- Archived records are hidden by default and shown with `include_archived=true`.
- Pagination limits are enforced.

## Out of scope
Linking clients to services (that is enrollments, next step), custom fields, search, import, hard delete, frontend.

## Deliverables
Migration 0002, code and tests, README API table updated, CI still green.