# Step 6: clients and services screens

## Goal
A professional can manage their clients and services from the web application, in a friendly interface, on top of the step 2 API.

## Scope
- Lists `/clients` and `/services`: cards ordered by name, 50 at a time with a "load more" button, and a "show archived" checkbox kept in the URL (`?archived=1`). Loading, empty, error and retry states.
- Forms `/clients/new`, `/clients/:id`, `/services/new` and `/services/:id`: create and edit. The edit screen can archive and unarchive, without confirmation because it is reversible.
- Client fields: name, phone, email, note, with a hint not to write sensitive data in the note. Service fields: name and default price, typed in shekels and sent as integer agorot, never computed with floating-point numbers.
- An edit sends only the changed fields. Personal data never appears in the URL.
- Navigation: Clients, Services, Agenda (coming soon), Payments (coming soon).
- Backend change: CORS also allows PATCH.

## Out of scope
Search, balances on client cards, delete, agenda and payments screens, dark mode, any new dependency.

## Look and feel

The app must feel friendly and easy, not like an admin tool. A professional with no technical background should enjoy opening it.

- Design tokens: all colors, radii, shadows and spacing live as CSS variables in one place (styles.css or a tokens file), so the theme can change later without touching components.
- Home screen after login: three large, colorful tiles (Clients, Agenda, Payments), each with its own color, a simple inline SVG icon drawn in the code, a Hebrew title and one short Hebrew line. Clients is active in this step; Agenda and Payments keep the "coming soon" badge. The tiles are links, fully usable by keyboard.
- Lists use rounded cards instead of plain rows; primary actions are large, clear buttons.
- Status chips (paid, partial, unpaid, archived) always carry text and an icon, never color alone.
- Accessibility: text contrast at least 4.5:1 (WCAG AA) on every colored background, visible focus on every control, target size at least 44px, animations such as hover lifts disabled when prefers-reduced-motion is set.
- Responsive: tiles and cards stack on a phone screen. Right-to-left layout stays correct everywhere, with CSS logical properties only.
- No UI library, no external font, no image or icon downloaded from the internet. System fonts that support Hebrew only.
- Dark mode stays out of scope.
- Tests keep passing, including the CSS direction check. Add a test that the home tiles are reachable by keyboard and that each tile has an accessible name.