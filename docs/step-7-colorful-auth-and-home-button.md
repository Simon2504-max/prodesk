# Step 7: colorful sign-in screens and a Home button

## Goal

Make the sign-in and register screens as friendly as the home screen, and make it obvious how to get back to the home screen from anywhere in the app. Small, visual step: no new feature, no backend change.

## Scope

- Sign-in and register screens: colorful and welcoming, in the same style as the home tiles. For example a colored background or gradient behind the card, the ProDesk name displayed large in the primary color, a short friendly Hebrew welcome line, rounded card, large colored primary button.
- Home button: a clear "Home" link with a house icon (inline SVG), placed first in the main navigation, visible on every screen after login. It shows the current-page state (aria-current) when on the home screen. The ProDesk name in the header keeps linking to home.
- Price display: the shekel sign must look as large as the digits (it currently looks smaller). Check the clients and services lists and the service form.
- All new visible text goes through the Hebrew dictionary (src/i18n/he.ts).

## Rules

- Same rules as steps 5 and 6: strict TypeScript, lint, no hard-coded visible text, CSS logical properties only, no color literal outside tokens.css, no UI library, no external font or image, no new dependency.
- Every new color goes into tokens.css and its text/background pair is added to the contrast test (at least 4.5:1).
- Right-to-left layout stays correct. Animations respect prefers-reduced-motion. Targets are at least 44px.
- Fictional data only.

## Tests

- The Home link exists on every logged-in screen, comes first in the navigation, is reachable by keyboard and has an accessible name.
- Sign-in and register screens still pass their existing tests (labels, errors, aria-live).
- The contrast test covers the new colors.
- Existing tests keep passing; CI stays green.

## Out of scope

New screens, dark mode, logo design, backend changes, agenda and payments screens.