# Handoff (2026-12-06)

State: main = dev = d47c701a, deployed on Dokploy (container healthy). PRs #193-#202 released.

## Ready specs (written against origin/dev 797ca0b5; dev has moved since)
UI-14 devices, UI-15 AI access, UI-16 antispam, UI-17 settings master-detail,
UI-25 tags, UI-30 deal board, UI-32 companies, UI-46 agenda week grid, UI-38 remove /mail top-bar compose.
Apply each with `specs/HAIKU-DEV.md` (Haiku low, literal; it stops on any "before" block mismatch).
On mismatch, refresh the spec with `specs/SPEC-WRITER.md` (Sonnet low) against current dev.

## Known fixes to make before development
- UI-32: after deleting from the company record page the spec keeps the user 6 s on a dead record.
  Required instead: navigate to the list at once, keep the "Annuler" toast, send the DELETE when the delay ends.
- UI-38: written before UI-37 (#195) merged; ListPane changed, refresh it.
- UI-15: "status row" was guessed as a line under each key (used / last used / never used).

## Follow-ups
- Remove OrganizationInput from contactsModule/ContactCard.tsx (UI-27 leftover).
- Stabilize e2e 23-mail-task (tasksNamed helper has no wait).

## Inventory
mission.md = parcel list; planned.txt / merged.txt = tracking. Remaining: HUB 3,4,7-14,16-25; INT 5,7,8,11,12,13,15,16; UI 12,13,18,22-24,26,28,31,33-36,43-45,47-55.
