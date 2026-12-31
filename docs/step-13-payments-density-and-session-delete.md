# Step 13: upcoming amounts in view, compact payment rows, delete a session

## Goal

Three product decisions after hands-on use of steps 10 to 12. The professional must see at a glance what is due now, what is late and what is expected to come in. The Payments screen must stay readable with many clients. A session that is no longer wanted is simply deleted: it disappears from the agenda, and its unpaid charges disappear with it. Builds on steps 8, 9, 10 and 12.

## Rules decided by the product owner

1. The real upcoming amount is always shown, in large type, instead of a zero. A zero amount is written as a quiet dash.
2. Payment lists are dense: one compact row per client, so that many clients are visible at once.
3. "Delete session" replaces "cancel" and "restore". A deleted session is not shown anywhere in the agenda or in lists of sessions. Nothing is erased from the database, because payments must stay traceable: the session is only marked as deleted (soft delete).
4. Deleting a session has the same money effect as cancelling had in step 10: unpaid automatic charges are voided; a charge with an active payment is kept and shows the permanent "review this charge" note; manual charges are never touched.
5. Deleting a session that has a charge with an active payment asks for an explicit confirmation that names the amount already paid.

## Backend

- Migration 0006: add a nullable `deleted_at` timestamp column to appointments. Existing cancelled sessions are marked as deleted by the migration (their unpaid automatic charges were already voided in step 10). The migration is reversible and must be tested on a throwaway database.
- `DELETE /appointments/{id}`: marks the session as deleted, runs the same automatic charge rule as cancelling (module `auto_charges.py`), and answers 204. Deleting an already deleted session or another account's session answers 404.
- A deleted session never appears in `GET /appointments` and answers 404 on `GET`, `PATCH` and every attendee route. Its attendees and charges stay in the database.
- The existing cancel and restore routes stay for compatibility, but the interface stops using them. A deleted session cannot be restored through the API.
- `GET /balances` and `GET /charges` ignore voided charges as today, so deleted sessions leave no unpaid amount.
- `GET /balances` already returns `due_now_agorot`, `upcoming_agorot` and `overdue_agorot`. Add totals only if the Payments screen needs them from the server; otherwise the screen sums the rows it already loads.
- Additive only, apart from the new column. The account always comes from `get_current_account`; logs contain ids only.

## Frontend

- Payments screen, headline: three large totals side by side (stacked on a phone): due now, late, upcoming. Upcoming has its own clear label and is never mixed into due now.
- Payments screen, list: one compact row per client with the name and three amount columns (due now, late, upcoming). A zero amount is a quiet dash. Amounts stay on one line. On a phone each row uses at most two short lines. The rows are sorted with the largest late amount first, then the largest due now amount, then the name. The "unpaid only" filter stays. A search box filters by client name over the rows already loaded.
- Client charges screen: keeps the due now and upcoming sections and subtotals of step 12, with the same dash for zero.
- Session screen: one "Delete session" button with a confirmation (the stronger confirmation of rule 5 when a payment exists). Cancel and restore buttons are removed. After deleting, go back to the agenda.
- Agenda: no cancelled style any more, because deleted sessions are not shown.
- Strings in the Hebrew dictionary, colors only in tokens.css (contrast test updated), logical CSS properties only, no new dependency.

## Tests

- Backend: delete answers 204 then 404 on a second call; another account answers 404; a deleted session is absent from the list and answers 404 everywhere; unpaid automatic charges are voided on delete; a charge with an active payment is kept; a manual charge is untouched; the balances drop the voided amounts; the migration marks previously cancelled sessions and can be reversed; isolation and 401 on the new route; the existing automatic charge tests keep passing.
- Frontend: the three headline totals; a dash for zero; the sort order; the name search; a client with only upcoming charges is listed; delete asks for confirmation, and the stronger confirmation names the paid amount; cancel and restore are gone; the agenda hides deleted sessions; fetch is always faked with awaited fake answers created up front.

## Out of scope

The AI assistant, permanent erasure of data on request, protection against duplicate payments, a "this week" total, sortable columns, recurring sessions, per-client billing settings, deployment.