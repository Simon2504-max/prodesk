# Step 9: payments screens ("who paid, who did not")

## Goal

A logged-in professional can see at a glance which clients have paid, which have paid part and which are late, record what each client owes (charges), record payments (including partial ones) and correct mistakes. Builds on the step 4 API (read docs/step-4-charges-payments.md and the backend schemas) and on the look and feel of steps 6, 7 and 8.

## Scope

- Replace the "coming soon" Payments placeholder (route /payments) with a real screen and remove the "coming soon" badge from the Payments tile and navigation link.
- **Balances screen (/payments)**: one card per client from GET /balances, ordered as the API orders them (most overdue first). Each card shows the client name, the amount still due, the amount paid, the overdue amount if any, and a status chip with icon and text: "all paid", "partly paid", "not paid", "late". A toggle "only clients who owe" uses only_unpaid=true. A summary line at the top (total still due, total overdue) is computed from the loaded rows, not by a second request. A card opens the client's charges.
- **Client charges screen (/payments/clients/:clientId)**: the charges of one client (GET /charges?client_id=...), ordered as the API orders them. Each row: description, amount, paid, remaining, due date, status chip (paid, partial, unpaid) and a "late" chip when overdue is true. A toggle shows voided charges (include_void=true), shown quieter with a "voided" chip. A "load more" button when the page is full (limit 100).
- **Charge detail (/payments/charges/:id)**: description, amount, paid, remaining, due date, period if any, status, and the list of payments (active and void, newest first, as the API returns them). Actions:
  - Add a payment: amount in shekels, date (default: today in Israel), method (optional free text), note (optional). A shortcut button "pay the full remaining amount" fills the amount.
  - Void a payment: needs an explicit confirmation step, because it cannot be undone from the screen. A voided payment stays visible, quieter, with a "voided" chip.
  - Edit the charge (see below) and void the charge. Void is offered only when the charge has no active payment; otherwise the action is hidden and a short hint says to void the payments first. Void needs the same confirmation step.
- **New charge (/payments/new, also reachable from a client's charges screen with the client preselected)**: client (active clients only), service (optional, active services; choosing one fills description and amount with the service name and price, both still editable), description, amount in shekels, due date (optional), and an optional "monthly fee" switch that reveals period start and period end (both required together, end not before start). The charge is created without any link to an appointment (see out of scope).
- **Edit charge (/payments/charges/:id/edit)**: description, amount, due date, period. The client and service cannot change and are shown read-only. The amount cannot go below what is already paid: say so before sending, using the paid amount. A voided charge cannot be edited: do not offer the action.
- Money: the API uses integer agorot, the screen shows and accepts shekels only (use the existing formatShekels and parseShekels; no floating point arithmetic on money, no agorot visible). Totals are summed as integers.
- Dates in this step (due date, period, payment date) are plain calendar dates with no time zone conversion. "Today" is the Asia/Jerusalem date; reuse the helper from src/format/datetime.ts. A payment date later than today in Israel is refused in the form. The backend tolerates a little more (tomorrow in UTC), so the form never sends a date the API would refuse.
- Validation mirrors the backend: description 1 to 200 characters, amount from 1 agora to 10,000,000 agorot (so the form limits are expressed in shekels), method at most 30 characters, note at most 200 characters, period both-or-none. Messages in Hebrew from the dictionary. Server error text is never shown raw.
- Names, amounts, descriptions and notes never appear in the URL, only record ids.
- Under the method and note fields, show a short hint: do not write card numbers, bank account numbers or identity numbers here (data minimization, as in the README).

## Backend

- No backend change is planned: POST is already allowed by CORS, and no DELETE or PUT is needed (voiding uses POST).
- If the API turns out to be missing something a screen needs, stop and tell me instead of changing it.

## Look and feel

- Payments color from the existing tokens (the home tile color). New tokens only in tokens.css, with every text and background pair added to the contrast test (at least 4.5:1).
- Status chips: paid (green), partial (amber), unpaid (neutral), late (red), voided (grey), always with icon and text, never color alone. Reuse the existing chip component.
- Balance cards are large and tappable, readable on a phone (360 px) and on desktop. Amounts are the most visible element of a card.
- Rounded cards, large buttons, targets at least 44px, visible focus, right-to-left correct, CSS logical properties only, animations respect prefers-reduced-motion.
- Empty states with a friendly message and a button: no clients owe money, no charges yet, no payments yet.

## Rules

- Same rules as steps 5 to 8: strict TypeScript, lint, no hard-coded visible text, no color literal outside tokens.css, no UI library, no external font or image, no console, no dangerouslySetInnerHTML.
- No new dependency without asking me first, with the exact version checked on the npm registry. Run npm audit and report the result as is.
- Reuse the shared pieces added in step 8 (loader, button action, select field, form components) instead of copying them.
- Fictional data only.

## Tests

- Money helpers: totals summed as integers, shekel text to agorot and back, the example 15000 agorot charge with a 7500 payment shows 150 and 75 and 75 shekels.
- Balances screen: loading, empty, filled, "only clients who owe", ordering kept, summary line correct, error with retry, late answer dropped.
- Client charges screen: statuses (paid, partial, unpaid, late, voided), include_void toggle, load more, error with retry.
- Charge detail: payments list with voided ones, add a payment (partial, then the exact remaining amount), payment above the remaining amount refused with a generic message when the API answers 409, "pay the full remaining amount" shortcut, void a payment with confirmation (and cancel of the confirmation), void a charge hidden while an active payment exists, void a charge with confirmation.
- Forms: validation messages, amount 0, negative, too large, text that is not a number, period with only one side or reversed, payment date (today in Israel accepted, tomorrow refused), edit sends only changed fields, amount below what is paid refused, service choice prefills description and amount, API errors (422, 404, 409, 500) mapped to generic Hebrew messages, disabled while sending.
- Navigation: the Payments tile and link are active, the Home link still comes first on every screen, a 401 anywhere clears the session.
- fetch is always faked; any unfaked call fails the test. CI keeps passing. Create every awaited fake
   answer up front (see the race fixed in step 8).

## Out of scope

Creating charges automatically (for every attendee of a session, or monthly for all clients), linking a charge to an appointment from the screen, receipts and invoices, reminders and messages, real payment processing, refunds beyond voiding, currencies other than ILS, tax, export, charts, search, roles and permissions, refresh tokens, deployment.
