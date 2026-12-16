# Tempo design charter

Tempo is the visual language of Cosmo CRM: calm, dense, fast. One action color,
one typeface, hierarchy by weight and size. The tokens live in `src/index.css`;
`src/index.css.contrast.node.test.ts` fails when a contrast pair regresses.

## Color roles

| Role | Token | Use |
|---|---|---|
| Action | `--brand` (`--brand-strong`, `--brand-soft`, `--brand-foreground`) | The only accent: primary buttons, links-as-actions, focus ring, selection |
| Surface | `--bg` on `--canvas` | One raised surface on a calm page; a tile never holds another tile |
| Text | `--fg`, `--mu` | Primary and secondary text (both >= 4.5:1 on `--bg` and `--canvas`) |
| Separator | `--bd` | Hairlines between rows and sections only |
| Control edge | `--bd-control` (`--input`, `--border-strong`) | Borders of inputs, checkboxes, selects (>= 3:1 on `--bg`) |
| Status | `--ok`, `--wn`, `--er`, `--lk` | Text and icons for success, warning, error, info |
| Status background | `--ok-soft`, `--wn-soft`, `--er-soft`, `--info-soft` | Banners and callouts; status text on them stays >= 4.5:1 |
| Data | `--chart-1..5` | Five OKLCH hues from the brand family, same lightness |

Rules: never use a raw hex in components, always a token. Status is never
conveyed by color alone (add an icon and a word).

## Type scale

Inter only. Sizes in px: **12 / 13 / 14 / 16 / 20 / 28**.

- 12: captions, badges (the floor, nothing smaller)
- 13: dense table cells and secondary text
- 14: body and controls (default)
- 16: emphasized body, mobile inputs
- 20: section titles
- 28: page titles and key figures

Hierarchy comes from weight (400, 500, 600) and size, not from color or
capitals. Numbers use `tabular-nums`. Line height 1.4 to 1.5 for text.

## Density

4 px spacing base (`--space-*`). Rows 48 px (`--row-h`), controls 36 px
(`--control-h`), 32 px dense, 44 px under 768 px. Gutter 24 px. Content width
up to `--content-max`, forms up to `--form-max`.

## Motion

Durations only from `--dur-fast` (120 ms: hover, press), `--dur-base`
(200 ms: popovers, toggles), `--dur-slow` (320 ms: page and panel
transitions), with `--ease-out-token`. Animate `opacity` and `transform`
only. Honor `prefers-reduced-motion` by removing the movement. The focus ring
is 2 px and is never removed.

## Four async states

Every data surface designs all four:

1. **Loading**: skeleton matching the final layout, no spinner-only screens
2. **Empty**: one sentence saying why, plus the next action
3. **Error**: what failed, what the user can do, a retry action
4. **Success**: the content, with confirmation toasts for writes

## Forbidden patterns

- Gradients (backgrounds, buttons, text)
- Nested cards (a tile inside a tile)
- Rows of three identical KPI cards
- Color-only status (always icon plus text)
- Text below 12 px
- Arbitrary text sizes such as `text-[11px]`; use the scale
- Raw color values or custom durations in components
- Removing or hiding the focus ring

## Accessibility

WCAG 2.2 AA. Text contrast 4.5:1, UI edges and focus indicators 3:1, touch
targets at least 24 px (44 px on mobile), full keyboard operation.
