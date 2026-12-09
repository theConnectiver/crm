# Design gate L62 (UIR-3)

Whole-app pass at 390 px and 1440 px, light and dark, on the local multi-user
stack (server and Stalwart fixture, French locale) with fictional data. Method:
`e2e/multi-user/35-design-gate-shots.spec.ts`, same screenshot approach as the
`E2E_SHOTS_DIR` spec of the Accès IA screens.

```
npm run build   # with VITE_BACKEND=http
E2E_SHOTS_DIR=docs/design/gate-l62 node e2e/multi-user/local-stack.ts 35-design-gate
```

The spec also measures each shot (`measures.json`, not committed): sideways
scroll, interactive targets under 44 px on phone (a control inside a label counts
as the label), and common English words in the visible text. Each image was
opened and looked at. Screenshots are in `docs/design/gate-l62/`.

Rules checked: French with "vous", targets >= 44 px under 768 px, no keyboard
shortcut hints, no sideways scroll on phones, product name COSMO CRM.

## Result per screen

Each cell: PASS, or the finding it was fixed under. Order: 390 light, 390 dark,
1440 light, 1440 dark.

| Screen | Images | 390 light | 390 dark | 1440 light | 1440 dark |
|---|---|---|---|---|---|
| login | `login-*.png` | PASS | PASS | PASS | PASS |
| Home (Accueil) | `home-*.png` | PASS | PASS | PASS | PASS |
| contacts | `contacts-*.png` | PASS | PASS | PASS | PASS |
| Contact hub (fil) | `contact-hub-*.png` | PASS | PASS | PASS | PASS |
| companies | `companies-*.png` | PASS | PASS | PASS | PASS |
| deals | `deals-*.png` | PASS after fix F1 | PASS after fix F1 | PASS | PASS |
| deal-sheet | `deal-sheet-*.png` | PASS after fix F1 | PASS after fix F1 | PASS | PASS |
| tasks | `tasks-*.png` | PASS | PASS | PASS | PASS |
| mail | `mail-*.png` | PASS | PASS | PASS | PASS |
| agenda | `agenda-*.png` | PASS | PASS | PASS | PASS |
| address-book | `address-book-*.png` | PASS | PASS | PASS | PASS |
| tags | `tags-*.png` | PASS | PASS | PASS | PASS |
| settings | `settings-*.png` | PASS | PASS | PASS | PASS |
| Settings: connected apps | `settings-connected-apps-*.png` | PASS | PASS | PASS | PASS |
| Settings: rules | `settings-rules-*.png` | PASS | PASS | PASS | PASS |
| À valider (approvals) | `approvals-*.png` | PASS | PASS | PASS | PASS |
| ai-access | `ai-access-*.png` | PASS | PASS | PASS | PASS |
| profile | `profile-*.png` | PASS | PASS | PASS | PASS |
| devices | `devices-*.png` | PASS | PASS | PASS | PASS |
| administration | `administration-*.png` | PASS | PASS | PASS | PASS |
| system | `system-*.png` | PASS | PASS | PASS | PASS |
| not-found | `not-found-*.png` | PASS | PASS | PASS | PASS |
| search | `search-*.png` | PASS | PASS | PASS | PASS |

Mail checkbox rows (20 px input inside a 44 px label) and the skip link
("Aller au contenu", visually hidden) pass. Sideways scroll: none on any screen.
English text found in the UI: none (the fixture mail subject "Private to root" is
data, not UI).

## Findings fixed in this PR

- **F1** Deals board, Responsable chips: single-letter choices (A, B, C) were
  35 px wide on phone. `DealListFilter.tsx` chips now have `min-w-11` under 768 px.
  Re-run after the fix: no target under 44 px.

## Follow-up parcels (larger, not fixed here)

- **F2 Mail checkbox in dark mode** (1440 px, "Tout sélectionner" and row
  checkboxes): the native checkbox renders as a bright white square on the dark
  surface. Style the shared `Checkbox` for dark (border and fill tokens).
- **F3 Contacts toolbar on phone** (390 px): the three icon-only buttons
  (columns, saved views, selection) wrap to two rows under the search field with
  no labels and an uneven layout. Fold them into one aligned row or a menu, with
  accessible names visible on long-press or in a sheet.
- **F4 Top bar title on phone**: Contacts and the contact hub show "COSMO CRM"
  while other screens show the screen name. Decide one rule (screen name) and
  apply it.
