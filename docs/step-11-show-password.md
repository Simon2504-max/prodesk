# Step 11: show or hide the password

## Goal

Let people check the password they are typing on the login and register screens. Small, frontend-only step: no backend change.

## Scope

- An eye button in the password field of the login and register forms. It switches the field between hidden and visible.
- The password is hidden by default, each time a screen opens.
- Submitting the form does not hide the password again: the field keeps the state the user chose, also after an error.
- The choice is not stored anywhere.

## Rules

- Same rules as the earlier frontend steps: strict TypeScript, lint, visible and spoken text in `src/i18n/he.ts`, CSS logical properties only, colors only in `tokens.css`.
- Icons are inline SVG. No new dependency.
- The button never submits the form, works with the keyboard and is at least 44px wide and high.
- Its accessible name tells what it does next: show or hide the password. The icon is decorative.
- The value, the label, the hint, the error links and the `autocomplete` values stay the same in both states.
- The password is written left to right, so the button sits where the text ends and never covers it.
- The browser must not spellcheck, capitalize or correct a visible password.
- Edge draws its own eye in password fields: it is hidden, so there is only one.

## Tests

On both screens:

- The password is hidden by default; the button shows it, then hides it, and its name follows.
- The value is kept and nothing is sent.
- The button is reached with Tab after the field and works with the keyboard.
- The hint and the errors stay linked to the field.
- Enter in the field still submits, and a visible password stays visible after a failed submission.

Checked by hand in a browser, because the test environment has no layout: the size of the button, its position and the single eye in Edge.

## Out of scope

Backend changes, a second field to confirm the password, a strength meter, remembering the choice.
