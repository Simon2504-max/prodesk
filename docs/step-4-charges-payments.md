# Step 4: charges, payments and balances

## Goal
A professional can record what each client owes (charges) and what the client has paid (payments), including partial payments, and see at a glance who has paid, who has paid part, and who is late. The billing model is not fixed: monthly fees, per-session fees and custom amounts all use the same two tables. ProDesk only records what the professional says was received; it never processes a payment.

## Scope
- Alembic migration 0004 with two tables, both carrying `account_id`:
  - `charges(id, account_id, client_id, service_id nullable, appointment_id nullable, description, amount_agorot, due_date nullable, period_start nullable, period_end nullable, status, voided_at nullable, created_at, updated_at)`
  - `payments(id, account_id, charge_id, amount_agorot, paid_on, method nullable, note nullable, status, voided_at nullable, created_at, updated_at)`
- `status` is `active` or `void` on both tables.
- Composite foreign keys including `account_id` (as in step 3) so the database refuses links between two accounts: charge to client, service and appointment; payment to charge.
- Routes:
  - `POST /charges`, `GET /charges`, `GET /charges/{id}`, `PATCH /charges/{id}`, `POST /charges/{id}/void`
  - `POST /charges/{id}/payments`, `POST /payments/{id}/void`
  - `GET /balances`
- The account always comes from `get_current_account`. Unknown body fields are rejected.

## Billing models (no fixed type)
- Monthly fee: a charge with `period_start` and `period_end` (for example 1 and 31 January) and a `due_date`.
- Per-session fee: a charge with an `appointment_id` (and usually the service price as amount).
- Anything else: a charge with just a description and an amount.
- `period_start` and `period_end` are both set or both empty, and `period_end` is not before `period_start`.
- Creating charges automatically (for every attendee of an appointment, or monthly for all clients) is out of scope for this step.

## Rules
- Money is an integer number of agorot (1 ILS = 100 agorot), never a float. `amount_agorot` is from 1 to 10,000,000 on charges and payments.
- `description` 1 to 200 characters. `method` optional, max 30 characters (free text such as cash, transfer, Bit). Payment `note` optional, max 200 characters.
- `paid_on` is a date and cannot be later than tomorrow in UTC (tolerance for time zones). `due_date` is a date.
- A charge is created for an active client; an archived client is refused (409). `service_id` and `appointment_id` are optional; another account's client, service, appointment or charge answers 404, like a missing record. An archived service is refused (409), as for appointments.
- Partial payments: a charge can have several active payments. The sum of the active payments can never exceed the charge amount (409). Adding a payment locks the charge row, so two simultaneous payments cannot exceed it.
- Computed fields on every charge response: `paid_agorot` (sum of active payments), `remaining_agorot` (amount minus paid), and `payment_status`: `unpaid` (nothing paid), `partial` (something paid, something remaining), `paid` (nothing remaining). Example: a 15000 charge with a 7500 payment is `partial`, paid 7500, remaining 7500.
- `overdue` is true when the charge is active, `remaining_agorot` > 0 and `due_date` is before today (Asia/Jerusalem date).
- Editing a charge (`PATCH`): `description`, `due_date`, the period and `amount_agorot` can change; the amount cannot go below what is already paid (409). The client, service and appointment cannot change. A void charge cannot be edited (409).
- Nothing is deleted. A charge is voided only when it has no active payment (409 otherwise: void the payments first). A payment can be voided; a void payment no longer counts. A payment cannot be added to a void charge (409). Voiding twice changes nothing (200).
- `GET /charges`: filters `client_id`, `payment_status`, `overdue=true`, `due_from`, `due_to`, `include_void=true`; ordered by `due_date` (empty last), then id; `limit` default 50, max 100, and `offset`. `GET /charges/{id}` also returns its payments (active and void), newest first.
- `GET /balances`: one row per client that has at least one active charge, with `total_due_agorot`, `total_paid_agorot`, `remaining_agorot`, `overdue_agorot` (remaining on overdue charges) and the number of active charges. `only_unpaid=true` keeps clients with something remaining. Ordered by `overdue_agorot` descending, then client name, then id. Same `limit` and `offset`. Void charges and void payments never count.
- Data minimization: no card, bank account or identity number is ever stored. The README tells users not to put such data in `note` or `method`.
- Error responses stay generic (409 is `{"detail": "Conflict"}`); 422 never echoes the submitted values; logs contain ids only, never descriptions, notes or client names.
- Timestamps are timezone-aware UTC. `updated_at` changes on every update.

## Tests
- Create, read, update, void for charges; payments added and voided; monthly, per-session and custom charges.
- Partial payments: unpaid, partial, paid statuses; several payments on one charge; a payment above the remaining amount refused; the exact remaining amount accepted; voiding a payment restores the remaining amount.
- Overdue: due date yesterday, today and tomorrow; paid charges and void charges are never overdue.
- Validation: amounts of 0, negative, too large, float or string; bad dates; period with only one side or reversed; future `paid_on`; too long text; unknown fields; wrong types.
- Rules: archived client or service refused; amount cannot go below what is paid; charge with active payments cannot be voided; no payment on a void charge; repeated voids change nothing; void records are excluded from balances.
- Balances: totals and ordering; `only_unpaid`; clients without charges absent; archived clients with a balance still listed.
- Concurrency (against a running database): simultaneous payments cannot exceed the charge amount.
- 401 on every route with a missing, invalid or expired token.
- Isolation (accounts A and B), read and write: A cannot read, update, void or pay B's charge, or void B's payment (all 404); A cannot use B's client, service or appointment in its own charge (404); A's lists and balances never include B's data; the database refuses a cross-account link inserted directly; B's data is unchanged after every attempt by A.
- Migration matches the models and downgrades cleanly with existing data.

## Out of scope
Automatic or recurring charge generation, receipts and invoices, reminders and messages, real payment processing, refunds beyond voiding, currencies other than ILS, tax, frontend.

## Deliverables
Migration 0004, code and tests, README API table updated, CI still green.