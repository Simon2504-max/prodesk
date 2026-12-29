# Step 3: appointments and attendance

## Goal
A professional can schedule appointments (an individual lesson, a group training, a session), attach clients to them and record who attended. Everything is scoped to the current account. Money is not part of this step.

## Scope
- Alembic migration 0003 with two tables:
  - `appointments(id, account_id, service_id nullable, title nullable, starts_at, ends_at, note nullable, status, cancelled_at nullable, created_at, updated_at)`
  - `appointment_attendees(appointment_id, client_id, account_id, attendance, created_at, updated_at)`, primary key `(appointment_id, client_id)`
- `status` is `scheduled` or `cancelled`. `attendance` is `expected`, `present` or `absent` (default `expected`).
- Routes (all under `/appointments`):
  - `POST /` create (optionally with `service_id`)
  - `GET /?from=...&to=...` list the appointments that overlap the period, ordered by start time, then id; `include_cancelled=true` to include cancelled ones; `limit` default 50, max 100; `offset`
  - `GET /{id}` read one, with its attendees
  - `PATCH /{id}` partial update of `title`, `service_id`, `starts_at`, `ends_at`, `note`
  - `POST /{id}/cancel` and `POST /{id}/uncancel`
  - `POST /{id}/attendees` add a client (body: `client_id`)
  - `PATCH /{id}/attendees/{client_id}` set the attendance
  - `DELETE /{id}/attendees/{client_id}` remove an attendee
- The account always comes from `get_current_account`. No route accepts an account id from the client; unknown body fields are rejected.

## Rules
- `starts_at` and `ends_at` must be timezone-aware (a datetime without a timezone is rejected), are stored in UTC, and `ends_at` must be after `starts_at`. The duration is at most 24 hours.
- `title` optional, 1 to 100 characters; `note` optional, max 500 characters.
- The list requires `from` and `to`; the period is at most 92 days. An appointment is returned if it overlaps the period.
- An appointment can have 0 to 200 attendees. Adding a client who is already an attendee changes nothing (200).
- Cross-account safety: a `service_id` or `client_id` that belongs to another account or does not exist answers 404, exactly like a missing record. The database also enforces this with composite foreign keys including `account_id`, so a bug in the code cannot link records of two accounts.
- An archived client cannot be added to an appointment (409). Existing attendees stay when a client is archived later.
- A cancelled appointment cannot be edited or have its attendees changed (409); only `uncancel` is allowed. Cancelling twice, or uncancelling a scheduled appointment, changes nothing (200).
- An attendee can be removed only while the attendance is `expected` (409 otherwise), so recorded history is never lost.
- No hard delete of appointments. Cancel instead.
- Error responses stay generic; 422 responses never echo the submitted values. Logs contain ids only, never titles, notes or client names.
- Timestamps are timezone-aware UTC. `updated_at` changes on every update.

## Tests
- Create, list, read, update, cancel and uncancel; attendees added, updated and removed; attendance values.
- Validation: naive datetimes, end before start, duration over 24 hours, too long title or note, list period missing or longer than 92 days, bad attendance value, unknown fields.
- Rules: archived client refused; cancelled appointment locked; removal refused once attendance is recorded; adding the same client twice; overlap logic at the period boundaries.
- 401 on every route with a missing, invalid or expired token.
- Isolation (accounts A and B), read and write: A cannot read, update, cancel or change attendees of B's appointment (all 404); A cannot use B's client or service in A's appointment (404); A's lists never show B's appointments; the database refuses a cross-account link even when inserted directly; B's data is unchanged after every attempt by A.
- Migration matches the models and downgrades cleanly.

## Out of scope
Recurring appointments, payments and charges, reminders and messages, conflict detection, calendar export, frontend.

## Deliverables
Migration 0003, code and tests, README API table updated, CI still green.