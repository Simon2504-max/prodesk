# Step 8: agenda and attendance screens

## Goal

A logged-in professional can see their week, create and edit sessions (appointments), add clients to a session, and mark each client as expected, present or absent. Builds on the step 3 API (read docs/step-3-appointments.md and the backend schemas) and on the look and feel of steps 6 and 7.

## Scope

- Replace the "coming soon" Agenda placeholder with a real screen and remove the "coming soon" badge from the Agenda tile and navigation link.
- Week view: the week starts on Sunday (Israel). Previous week, next week and "today" controls. Sessions are shown per day, ordered by start time. On desktop the seven days sit side by side, on a phone they stack as a list. Each day shows its date and its sessions as cards in the agenda color. Cancelled sessions are shown with a "cancelled" chip (icon and text) and are visually quieter.
- The week is loaded with the API's from/to range (at most 92 days; one week is requested). A late answer for an old week is dropped.
- Create session (/agenda/new): title, service (optional, chosen among active services), date, start time, end time, note. Edit session: same fields. Cancel and uncancel, no confirmation because both are reversible.
- Session detail (/agenda/:id): title, date and time, service, note, cancelled state, and the list of attendees. Add an attendee chosen among active clients not already in the session. Mark each attendee expected, present or absent with clear large buttons and a colored chip (icon and text). Remove an attendee only while their state is "expected" (the API refuses otherwise: hide the action instead of showing an error). A short summary line, for example "3 present, 1 absent, 2 expected".
- Times: the API stores UTC. The professional types and reads Asia/Jerusalem local time. Conversion must be correct across daylight saving changes (winter and summer), and a session that ends after midnight must stay attached to its start day. Reuse and extend src/format/datetime.ts; never use a naive local Date conversion for a stored value.
- Validation mirrors the backend: title required and within its limit, end after start, note within its limit. Messages in Hebrew from the dictionary. Server error text is never shown raw.
- Names, notes and times never appear in the URL, only record ids and the week as a date (for example ?week=2027-01-03).

## Backend

- CORS allows GET, POST and PATCH. Add DELETE (needed to remove an attendee) and nothing else. Update the CORS tests: DELETE from the allowed origin passes preflight, from another origin it does not.
- No other backend change. If the API turns out to be missing something a screen needs, stop and tell me instead of changing it.

## Look and feel

- Agenda color from the existing tokens (violet, as the home tile). New tokens only in tokens.css, with every text and background pair added to the contrast test (at least 4.5:1).
- Attendance chips: expected (neutral), present (green), absent (red or amber), always with icon and text, never color alone. Reuse the existing chip component.
- Rounded cards, large buttons, targets at least 44px, visible focus, right-to-left correct, CSS logical properties only, animations respect prefers-reduced-motion.

## Rules

- Same rules as steps 5, 6 and 7: strict TypeScript, lint, no hard-coded visible text, no color literal outside tokens.css, no UI library, no external font or image, no console, no dangerouslySetInnerHTML.
- No new dependency without asking me first, with the exact version checked on the npm registry. Run npm audit and report the result as is.
- Fictional data only.

## Tests

- Date helpers: a winter date and a summer date, the days of the daylight saving changes, a session crossing midnight, week start on Sunday, week boundaries at month and year ends, conversion both ways with no drift.
- Week view: loading, empty week, filled week, cancelled session, navigation between weeks, error with retry, late answer dropped.
- Forms: validation messages, end before start refused, create, edit sends only changed fields, cancel and uncancel, API errors (422, 404, 409, 500) mapped to generic Hebrew messages, disabled while sending.
- Attendance: add attendee (including adding the same client twice), change state, remove only while expected, summary line updates, a 401 anywhere clears the session.
- Navigation: the Agenda tile and link are active, the Home link still comes first on every screen.
- fetch is always faked; any unfaked call fails the test. CI keeps passing.

## Out of scope

Recurring sessions, reminders and notifications, calendar export or sync, drag and drop, month view, charges and payments, search, deleting a session for good, roles and permissions, refresh tokens, deployment.