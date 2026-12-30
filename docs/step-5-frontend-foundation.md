# Step 5: frontend foundation

## Goal
A web application, in Hebrew and right-to-left, where a professional can register, log in, see an empty application shell and log out. This step is the foundation for the next screens (clients and services, agenda, payments and balances). It adds no business screens.

## Scope
- New directory `frontend/`: Vite, React and TypeScript in strict mode. Keep dependencies minimal and pin exact versions; commit the lockfile. Use react-router for routes. Add a data-fetching library only if the plan justifies it.
- Tooling: ESLint with typescript-eslint, Vitest with Testing Library and jsdom, a type check and a production build, all runnable with npm scripts.
- Language: `<html lang="he" dir="rtl">`. Every visible text lives in a typed Hebrew dictionary (for example `src/i18n/he.ts`); no hard-coded visible strings in components. The structure must allow adding another language later without touching components.
- CSS: logical properties only (`margin-inline-start`, `padding-inline-end`, `text-align: start`); no physical `left` or `right`. A small check script, run in CI, fails when they appear.
- Money: the API counts in integer agorot. A helper `formatShekels(agorot)` shows shekels for display (for example 7500 gives 75.00 ₪, 15000 gives 150.00 ₪). Integers in; never store or compute with floating-point money; division only for display. The interface never shows agorot.
- Dates: the API sends UTC ISO strings. Helpers show dates and times in the Asia/Jerusalem time zone.
- API client (`src/api/`): base URL from `VITE_API_URL` (default `http://localhost:8000`); typed functions for register, login and `GET /me`; the Bearer token is attached automatically; on 401 the token is cleared and the user returns to the login screen; server errors are mapped to generic Hebrew messages (raw server text is never displayed).
- Authentication screens: register (account name, email, password) and login. Client-side checks mirror the API (password 10 to 128 characters, valid email), but the API stays the authority. Logout.
- The token is kept in `sessionStorage` for now, and is cleared when it expires or on logout. This is a documented development limitation: refresh tokens and safer storage are planned before real users.
- Protected routes: anything except login and register redirects to login when there is no token.
- Application shell after login: a header with the account name (from `/me`) and a logout button, and a navigation with placeholders for Clients, Agenda and Payments marked as coming soon.
- Backend change: CORS in the API. Allowed origins come from an environment variable (`CORS_ORIGINS`, comma separated); the default is none. `.env.example` sets `http://localhost:5173` for development. Allow only the methods and headers the app needs (including Authorization and Content-Type), no credentials. Tests prove that an allowed origin gets CORS headers and another origin does not.
- Accessibility basics: labelled fields, visible focus, keyboard use, errors announced with `aria-live`.
- If Windows (Smart App Control) blocks the native programs used by the toolchain, run it in a Node container instead, and document the command in the README.

## Rules
- Code, comments and commits in English; visible text in Hebrew only through the dictionary.
- No secret in the frontend. The token and the password are never logged or put in a URL.
- No `dangerouslySetInnerHTML` and no `eval`.
- Run `npm audit` and report the result; do not silence warnings without saying so.
- `node_modules/` and `dist/` are git-ignored.
- Fictional data only.

## Tests
- `formatShekels`: 0, 1, 99, 100, 7500, 15000, 10,000,000, and rejection of negative or non-integer values.
- Date helpers: UTC to Asia/Jerusalem, including a winter and a summer date.
- API client: token attached; 401 clears the token and redirects; network error; mapping of 409 and 422 to generic messages; no raw server text shown.
- Forms: validation messages in Hebrew; submit disabled while sending; error shown after a failed login.
- Routing: protected route redirects; after login the shell shows the account name; logout clears the token.
- Page direction is rtl and the language is he; the physical-direction CSS check passes.
- Backend: CORS allowed and refused origins.

## CI
Add a frontend job: install from the lockfile, lint, type check, tests, build and the CSS check. The existing backend job is unchanged.

## Out of scope
Clients, services, agenda, payments and balances screens; refresh tokens; password reset; deployment; dark mode; other languages; mobile app.

## Deliverables
`frontend/` project, CORS change with tests, `.env.example` and README updated, CI with the frontend job green.