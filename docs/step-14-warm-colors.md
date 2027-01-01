# Step 14: warm colors

## Goal

Give ProDesk a warmer look with more color, without changing how any screen is laid out. Decided by the product owner after comparing mockups: palette A (terracotta) and option 2 (one tint per section: clients plum, agenda terracotta, payments honey). Builds on the tokens of steps 5 to 13.

## Rules decided by the product owner

1. **Only colors change.** No change to layout, spacing, font sizes, pagination, order of elements or screen structure. The phone layout is approved as it is.
2. The single exception is the Home screen: each of the three rows (clients, agenda, payments) gets an icon and one short information line, as in the mockup.
3. Colors stay defined only in `frontend/src/tokens.css`. Existing token names stay where possible, so that components need no change; only their values change. New tokens are added for the section tints.
4. Every text and background pair keeps a contrast of at least 4.5:1, checked by the existing contrast test, which must list the new pairs.
5. The meaning of status colors does not change: red for late, amber for due now, green for upcoming.

## Palette

| Use | Value |
|---|---|
| Page background | `#FBF4EA` |
| Card background | `#FFFFFF` |
| Main text | `#2B2118` |
| Muted text | `#6A5A4C` |
| Accent (buttons, links, names, agenda section): terracotta | `#A8461F` |
| Accent soft background | `#F3E3D3` |
| Late | `#B3261E` |
| Due now | `#8A5300` |
| Upcoming | `#2F6B57` |
| Clients section: plum | `#7A3E5A`, soft background `#F2E1E8` |
| Payments section: honey | `#7A5200`, soft background `#F1E6C4` |

Text on a filled accent button is white (`#FFFFFF`). Focus rings must stay clearly visible on the new backgrounds (at least 3:1 against the page).

## Frontend

- Update the color tokens and add the section tokens listed above. Keep one place for each color.
- Primary buttons, links, client names and active states use the accent. Secondary buttons and borders use the warm muted tones.
- Payments screen: palette A as in the mockup (three totals in due now, late and upcoming colors, rows on white cards with the accent for client names).
- Agenda cards: a terracotta bar on the start side of each card (logical property `border-inline-start`). Client cards: a plum bar on the start side, with the plum client name.
- Home screen: three rows in the same structure as today. Each row has an icon in a soft square of its section color (clients plum, agenda terracotta, payments honey), the title in the section color, and one information line in muted text: the number of active clients, the number of sessions today, and the amount due now. The amounts and counts come from the existing API routes, with no backend change and no new route. If a value cannot be loaded, the line is simply not shown and the row still works. The amount uses the existing shekel formatting.
- Icons are drawn like the existing ones in `components/icons.tsx`. No new dependency.
- Strings for the information lines go in the Hebrew dictionary. Colors only in tokens.css, logical CSS properties only.
- Form fields, validation errors, confirmation dialogs, the password eye and every other screen take the new palette through the tokens, with no structural change.

## Tests

- The contrast test covers every new text and background pair, including white on accent, each section color on its soft background and on white, muted text on page and on cards, and the three status colors on white.
- A check that no color value appears outside `tokens.css` keeps passing.
- Home: each row shows its information line when the data loads; a failed request hides the line without an error; a late answer is dropped after leaving the screen; the amount is formatted in shekels; fetch is always faked with awaited fake answers created up front.
- The existing screen tests keep passing unchanged, which also shows that the structure did not change.
- Visual check at phone and desktop widths on every screen: nothing overflows and nothing moved.

## Out of scope

Any layout or pagination change, dark mode, new fonts, a logo, animations, new screens, the AI assistant, deployment.