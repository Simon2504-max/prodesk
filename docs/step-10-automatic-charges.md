# Step 10: automatic charges from bookings

## Goal

A professional should not type the same thing twice, and should never lose a payment because attendance was not recorded. When a client is added to a session, the charge for that session is created automatically; it disappears only if the client is marked absent. The Payments screens ("who paid, who did not") are then always up to date. Builds on step 3 (appointments and attendance), step 4 (charges and payments) and step 9 (payments screens).

## Rules decided by the product owner

1. A charge is created automatically as soon as a client is added to a session (booked), whatever the attendance state, as long as the session has a service with a price.
2. A client marked **absent** owes nothing: the automatic charge is voided, provided no active payment exists. If the client is moved back to expected or present, the charge is created again.
3. Marking a client **present** keeps the charge unchanged.
4. When a client is removed from a session (only possible while expected), the automatic charge is voided, provided no active payment exists.
5. When a session is **cancelled**, its automatic charges are voided, provided they have no active payment. When a session is uncancelled, every attendee who is not absent gets an automatic charge again.
6. When the service or the start time of a session changes, the automatic charges that have no active payment follow the change (see Backend). Charges with a payment never change by themselves.
7. A charge that already has an active payment is never voided or changed automatically. The screens tell the professional to review it.
8. No special case for monthly packages in this step: every booked client gets the per-session charge, and the professional can void a charge by hand. A "no charge for this client" setting is a later step.
9. Manual charges are never touched by any automatic rule.
10. A charge voided by hand does not come back by itself. A charge is created only when an operation moves the attendee from "owes nothing" to "owes": added to the session, absent then expected or present, session uncancelled, or a service with a price set on a session that had none. Marking a client present or moving the session never creates a missing charge, so bookings made before this step stay without one.
11. When only the start time changes, only the due date of the unpaid charges follows. The amount stays as it is, including an amount edited by hand or a service price changed since. When the service changes, the service, the description and the amount follow.
12. An automatic charge is never created for an archived client, like manual charges. The booking operation still succeeds, and a charge that already exists still follows the other rules.

## Backend

- Migration 0005 on `charges`: a `source` column (`manual` or `auto`, not null, default `manual`, CHECK on the two values), a CHECK that `source = 'auto'` implies `appointment_id` is not null, and a partial unique index on `(account_id, appointment_id, client_id)` where `source = 'auto'` and `status = 'active'`, so two active automatic charges can never exist for the same client and session, even under concurrent requests. Existing rows become `manual`. No backfill: bookings made before this step get no automatic charge. The migration must downgrade cleanly with existing data.
- One single function decides what an attendee's automatic charge must be (create, void, update or leave), and every operation below calls it, so the rules live in one place. An attendee owes the session if and only if the session is scheduled (not cancelled), the attendee is not absent, and the session has a service whose default price is at least 1 agora. A charge is created when an operation makes this become true (rule 10) and the client is not archived (rule 12), and voided when it is false.
- Operations that call it, each inside the same database transaction as the change itself (a failure rolls back both): add attendee, set attendance, remove attendee, cancel and uncancel a session, update a session when `service_id` or `starts_at` changes.
- The charge content: `client_id` and `appointment_id` from the booking, `service_id` from the session, `description` is the service name, `amount_agorot` is the service's default price at that moment (changing the service price later does not change existing charges), `due_date` is the calendar date of the session start in Asia/Jerusalem (not the UTC date), `source` is `auto`, status `active`. Archived services are fine (the price is still known).
- When a session's service or start time changes: automatic charges without an active payment are updated (service, description and amount when the service changes, due date when the start changes; rule 11), or voided if the new situation wants no charge (service removed, price 0); attendees who owed nothing before the change and now owe the session get one. Charges with active payments are left untouched.
- Idempotent: nothing is created if an active automatic charge already exists for that client and session. A void automatic charge does not block a new one.
- Lock the session row (already done for changes) and the attendee row, and lock the charge row before voiding or updating it, as in step 4, so a payment recorded at the same time can never be voided under.
- Voiding follows the step 4 rule: only a charge without active payments. When a charge has active payments it is left unchanged and the operation still succeeds.
- API shape, additive only (no new route, no removed or renamed field):
  - `ChargeOut` gains `source`.
  - `AttendeeOut` gains `charge_id` (the id of the active automatic charge of that client in that session, or null). It is returned everywhere attendees are returned. Compute it with one query for the whole list, not one query per attendee.
- Logs contain ids only, never names, descriptions or amounts.
- The account always comes from `get_current_account`; another account's records answer 404; no change to authentication or CORS.

## Frontend

- Session screen (attendees): after adding a client, a short message announces that a charge was created, with a link to it. When the session has no service or a zero price, a hint says that no charge was created and why. When a client is marked absent, a message says the charge was cancelled; when it could not be cancelled because it has payments, a clear message says so and links to the charge. The same applies when a client is removed. Each attendee who has a `charge_id` shows a small link or chip to the charge. Messages use `aria-live`.
- Session form: when the service or the start time of a session with attendees is changed, a short note says that the unpaid charges will follow the change.
- Charge screen: a chip or line "created automatically" when `source` is `auto`.
- Payments screens need no structural change: they already read the API on every visit. Charges of future sessions appear as unpaid and not late; they become late the day after the session.
- Strings in the Hebrew dictionary, colors only in tokens.css (new pairs added to the contrast test), logical CSS properties only, no new dependency.

## Tests

- Backend: adding an attendee creates one charge with the right client, session, service, description, amount and due date; adding twice creates one; absent voids it; back to expected or present recreates it; present keeps it; removal voids it; with an active payment it is kept in each of those cases; cancel voids the unpaid ones and keeps the paid ones; uncancel recreates for attendees who are not absent; no service and zero price create nothing and still succeed; a service or start time change updates unpaid charges, voids them when the service is removed, creates them when a service with a price is set, and leaves paid ones untouched; the service price change afterwards leaves existing charges unchanged; a manual charge for the same session is never touched; a charge voided by hand stays void after present and after a time change; a booking without a charge gets none when marked present; an edited amount survives a time change; an archived client never gets a new charge (absent then present, uncancel, service set) and the operation still succeeds; the due date is the Israel date, including a session just after midnight local time and sessions on the days of the daylight saving changes; concurrency (two simultaneous adds create one charge; a payment and a void at the same time never void a paid charge); the partial unique index refuses a duplicate inserted directly; the migration upgrades and downgrades with existing data.
- Isolation: account A can never create, void, update or see charges of account B through bookings or attendance; all attempts answer 404 and leave B's data unchanged.
- Existing appointment and attendance tests keep passing (update the expectations that a booking now creates a charge), and 401 on every route is still tested.
- Frontend: messages after add, absent, remove and cancel; link to the charge; hint when no price; review message when payments exist; note when the service or time changes; the "created automatically" chip; fetch is always faked, with awaited fake answers created up front.

## Out of scope

A per-client or per-booking "no charge" setting and monthly packages, no-show fees, choosing the amount at the moment of booking, backfilling old bookings, recurring sessions, receipts and invoices, reminders, refresh tokens, deployment.