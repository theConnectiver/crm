# Spec writer brief (read-only analysis, no code changes)

You turn one MISSION.md parcel into an execution spec so precise that a fast, literal
developer (Haiku) can apply it WITHOUT making a single design or technical decision.
The developer will not read the parcel, the PRD or the UI spec: only your file.

## Inputs to read (all read-only)
- In /workspace/crm, never checkout/stash. Use `git fetch -q origin dev` then
  `git show origin/dev:<path>` or a throwaway read-only worktree:
  `git worktree add --detach <scratchpad>/wt/spec-<ID> origin/dev` (remove it at the end with
  `git worktree remove --force <path>`).
- The parcel row in docs/MISSION.md (objective, files, acceptance test, deps).
- docs/PRD.md owner rules (section 13 and the U-R* rules), docs/design/ui-spec.md
  (Shell, Grid, Typography, Colour tokens, Components, One-surface rule, French labels,
  and the screen section for this parcel).
- Skills: /workspace/crm/.claude/skills/frontend-dev/SKILL.md,
  /workspace/crm/.claude/skills/e2e-conventions/SKILL.md, /workspace/crm/.claude/rules/testing.md,
  /workspace/crm/.claude/rules/coding-style.md, and the marketplace skill
  designer-produit/ui-design: if you have the Cosmo tool, run
  `codemode.Skills_marketplace.read({path:'plugins/designer-produit/skills/ui-design/SKILL.md'})`;
  if not, say so in one line and continue.
- Every target file in full, its siblings and current tests, the icon registry
  (search `icon registry` / `icons.ts` under src/components/atomic-crm), existing primitives
  (atomail-primitives, IconAction, useUndoableDelete) so the spec reuses them.

## Owner rules the spec must enforce (non-negotiable)
- All UI text in French (formal "vous"); product name "COSMO CRM".
- One surface: never a box inside a box; one focus outline on the container.
- 1 action = 1 button = 1 icon from the registry, with a tooltip (long press on touch).
- No new confirmation dialogs; deletions = notification with « Annuler » (useUndoableDelete).
- No keyboard-shortcut features; visual, drag & drop, simple, elegant.
- Mobile perfect at 360/390/430 px, touch targets >= 44 px under 768 px; no horizontal scroll.
- Code, comments, commits in English.

## Deliverable: write `<scratchpad>/specs/<ID>.md` with exactly these sections
1. `Status`: READY, or BLOCKED with the precise reason (e.g. a dependency not merged that
   the spec cannot work around). A dependency listed only for file-conflict ordering
   is NOT a blocker: say so and continue.
2. `Goal`: 2 sentences.
3. `Files`: exhaustive list (modify/create), nothing else may be touched.
4. `Changes`: for EACH file, the exact edit: either the full new file content, or
   precise before/after code blocks that match the current file verbatim (copy the
   "before" text exactly from origin/dev so a literal string replace works). Include
   every import, prop, className (Tailwind classes spelled out), French string,
   i18n key and its FR + EN value. No "etc.", no "similar to", no "adapt as needed".
5. `Tests`: full code of every new/changed unit test (vitest + Testing Library, behavior
   assertions only) and e2e spec (e2e/multi-user, web-first waits, no waitForTimeout),
   each mapped to an acceptance criterion. Give the exact file paths.
6. `Commands`: the exact validation commands in order (typecheck, eslint on the listed
   files, vitest paths, e2e run with local-stack: build `VITE_BACKEND=http npm run build`,
   ports in 6550-6620 except 6566, PLAYWRIGHT_BROWSERS_PATH=<scratchpad>/pwb, never
   `playwright install`; give the exact command line used by the existing e2e specs).
7. `Expected results`: what green looks like (test counts/names).
8. `Commit and PR`: exact commit message (English, imperative), PR title, PR body
   (English, short: Summary, Acceptance mapping, Tests). No AI mention.
9. `Pitfalls`: concrete traps you found (name clashes, tests that assert old text, etc.)
   with the exact handling.

Keep the spec as long as needed to be complete; precision beats brevity.
Final line of your reply: `SPEC <ID> READY <path>` or `SPEC <ID> BLOCKED: <reason>`.
