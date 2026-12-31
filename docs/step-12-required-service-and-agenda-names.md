# Step 12: required service, optional title, participants in the agenda, due now versus upcoming

## Goal

A session without a service can never produce a charge, so a payment could be forgotten. Every session must therefore have a service. The title becomes optional and defaults to the service name, and the agenda shows who is in each session. Payment totals also separate what is due now from what is upcoming, because automatic charges now exist before the session takes place. Builds on steps 3, 4, 8, 9 and 10.

## Rules decided by the product owner

1. The service is **mandatory** for every new session. To charge a group activity such as a workshop, the professional creates a service for it with its price (the price is per participant).
2. The title is **optional**. When it is empty, the displayed title is the service name. The default follows the service: if the service is renamed, the displayed title follows.
3. The agenda shows, for each session, its time, its displayed title and the names of its participants.
4. Sessions that already exist without a service stay readable and listed. Editing one requires choosing a service.
5. A charge is **due now** when its due date is today (Asia/Jerusalem) or earlier, and **upcoming** when its due date is later than today. Late charges (due date before today) stay a subset of due now. Totals shown to the professional put what is due now first and what is upcoming separately.

## Backend

- `POST /appointments`: `service_id` is required and cannot be null. A missing or null value answers 422. The existing rules stay: another account's service answers 404, an archived service answers 409.
- `PATCH /appointments/{id}`: `service_id` cannot be set to null (422). Changing it to another active service still works and still updates unpaid automatic charges (step 10). `title` can still be cleared (null).
- No migration: the column stays nullable so that existing rows remain valid. The rule lives in the API.
- Every appointment response gains two read-only fields: `service_name` (null for a legacy session without service) and `display_title` (the title when it is not empty, otherwise the service name, otherwise null).
- `GET /appointments` (the agenda list) gains, for each appointment, `attendees`: a list of `client_id`, `client_name` and `attendance`, ordered by name then id. It includes archived clients and cancelled sessions when those are listed. The number of database queries does not grow with the number of appointments or attendees (no query per appointment). The detail route keeps its current attendee list.
- Charges and balances: each charge response gains a read-only `upcoming` flag (true when the due date is after today in Asia/Jerusalem, computed with the same today as `overdue`). Each client entry of `GET /balances` gains the amounts `due_now` and `upcoming` in agorot, computed in the database; their sum equals the existing remaining total, which stays unchanged. Voided charges and voided payments are ignored as today. No migration.
- Additive only: no route, field or status code is removed or renamed, apart from the new 422 on creation and update described above.
- The account always comes from `get_current_account`; another account's names and services never appear; logs contain ids only, never names or titles.

## Frontend

- Session form (create and edit): the service is the first field, required, chosen among active services. When no active service exists, the form says so and links to the services screen instead of showing an empty list. The title is optional, labelled as optional, and its placeholder shows the name of the selected service, which is what will be used. Leaving it empty sends no title. Editing a legacy session without service shows the service field empty and required.
- Agenda week view: each session card shows the time, the displayed title and the participant names. With more than three names, show three and "+N". On a phone the names wrap on several lines without overflow. Cancelled sessions stay visibly quieter, as today.
- Payments screen: the headline total is the amount due now, with the late amount highlighted as today, and the upcoming amount is shown separately in a quieter style. Each client card shows the amount due now and, when it is not zero, the upcoming amount. A client who only has upcoming charges is still listed, with a due-now amount of zero. The words are clear in Hebrew so that nobody reads an upcoming amount as money already owed.
- Client charges screen: charges due now come first with their subtotal; upcoming charges are in a separate section below with their own subtotal and heading.
- Session screen: the displayed title replaces the title everywhere it is shown.
- The hint about "no charge because there is no service" stays only for legacy sessions.
- Strings in the Hebrew dictionary, colors only in tokens.css (new pairs in the contrast test), logical CSS properties only, no new dependency.

## Tests

- Backend: create without service and with a null service answer 422; update with a null service answers 422; creating with another account's service answers 404 and with an archived one 409; a legacy session (inserted without service) can still be read, listed and updated once a service is chosen; `display_title` with a title, without a title, after the service is renamed, and for a legacy session without title; the agenda list returns the names, including an archived client and a cancelled session; the number of queries stays constant as appointments and attendees grow; isolation (names of account B never appear for account A, 401 on every route); the automatic charges tests keep passing, with their fixtures updated to use a service; the `upcoming` flag and the `due_now` and `upcoming` balance amounts for a charge due today, yesterday and tomorrow, with a part-paid charge, a voided charge and a voided payment, and their sum equal to the remaining total; isolation for the new fields.
- Frontend: the form refuses a missing service; the title placeholder follows the selected service; an empty title sends no title; no active service shows the hint and the link; a legacy session requires a service; the agenda card shows the displayed title and names, "+N" beyond three, and the cancelled style; the Payments screen and the client screen show due now and upcoming separately and a client with only upcoming charges shows zero due now; late answers are still dropped; fetch is always faked with awaited fake answers created up front.

## Out of scope

Showing attendance on the agenda cards, changing existing sessions automatically, recurring sessions, a per-client billing setting, per-session price override, drag and drop, deployment.