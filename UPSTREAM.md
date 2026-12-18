# Upstream provenance

## Source

| Item | Value |
|---|---|
| Project | Atomic CRM |
| Repository | https://github.com/marmelab/atomic-crm |
| Pinned commit | `bfcb138bd549b03fa7c4a8c03c8212b6fd08b8bf` (merge of pull request 438) |
| Licence | MIT, copyright (c) 2024-present, Francois Zaninotto, Marmelab |
| Licence file | `LICENSE.md`, kept unchanged from upstream |
| Notice | `NOTICE` states the fork, the pinned commit and the copyright |

The fork was decided by the owner. The whole upstream tree is the base of this
project. No other external repository is used. Future upstream releases are not merged:
upstream is a source of ideas only once this fork diverges (PRD risk R5).

## Third-party calls removed (parcel F1)

| Call | Location | Action |
|---|---|---|
| Shadcn Admin Kit usage beacon | `src/components/admin/admin.tsx` | Removed |
| Atomic CRM usage beacon | `src/components/atomic-crm/root/CRM.tsx` | Removed |
| React Admin usage beacon (inside `ra-core`) | `node_modules/ra-core` | Switched off: `disableTelemetry` is always passed last to `CoreAdminUI` in `Admin` and `CRM`, so no prop can re-enable it |
| `favicon.show` and the favicon of contact company domains | `providers/commons/getFaviconUrl.ts` | File deleted, with `getCompanyAvatar`, `getContactAvatar`, their tests, `fetchWithTimeout` and `unsupportedDomains.const.ts` |
| Gravatar lookups | `providers/commons/getContactAvatar.ts` | Deleted (it leaked a hash of each contact email) |
| Remote image of a stored avatar or logo, and the vCard export fetch of it | `Avatar.tsx`, `CompanyAvatar.tsx`, `ExportVCardButton.tsx` | Only `data:`, `blob:` and same-origin sources are used (`misc/localImageSrc.ts`); otherwise initials |

Left for later parcels, listed here so they are not forgotten:

- `supabase/migrations/20261109180000_fetch_favicon_ico.sql` and `supabase/schemas/02_functions.sql` (database-side favicon fetch): deleted with `supabase/` in U2.
- Fake data generators (`providers/fakerest/dataGenerator/`) still contain `marmelab.com` image URLs. They only feed demo mode, unit tests and stories, and the avatar guard above stops them from loading. U2 drops demo mode.
- Documentation links to `marmelab.com` in `src/components/admin/ready.tsx` and `error.tsx` are plain anchors (no request until clicked); revisited with the rebrand in U2.
- `<img>` and fetch calls on user-stored sources do not go through `localImageSrc`: `image-field.tsx`, `ImageEditorField`, `AttachmentField`, `NoteAttachments` and `providers/supabase/dataProvider.ts`. They load whatever URL the user stored; to be guarded or moved to the local store in a later parcel.
- `doc/` is upstream documentation and is not rewritten here.

## Executable surface review

Method: file listing, header comment read for every file, pattern scan of all hooks,
scripts and settings for network calls (`http`, `fetch`, `curl`, `wget`), process
spawning, `eval` / `new Function`, secret environment variables and agent-directed
instructions ("ignore previous...", exfiltration). The scan was not a line-by-line
read of the 3,800 lines of hooks and scripts. Result: no outbound network call to an
external host, no prompt injection, no secret access. The only network call in these
files is `fetch("http://localhost:54321")` in `.claude/scripts/apply-migrations.mjs`
(local Supabase; the script was removed in CLN-1 P-D).

### `.husky/`

| Item | Decision | Reason |
|---|---|---|
| `pre-commit` | Kept | Runs `make registry-gen`, `lint-staged` and `git update-index --again`; local only, no network |

### `scripts/`

| Item | Decision | Reason |
|---|---|---|
| `renderRuntimeConfig.ts` and its test | Kept | Renders `config.js` from `VITE_*` variables; local file output; reworked in U1 and U2 |
| `sonnerStylesheet.ts` and its test | Kept | Added by UL0-4: build plugin that stops Sonner injecting an unnonced `<style>` (blocked by the CSP); the CSS ships as a stylesheet from `self`; no network |
| `generate-registry.mjs` | Kept | Generates `registry.json` locally for the pre-commit hook; no network |
| `smoke.ts` | Kept | Added by D1: post-deploy smoke check of `/healthz` and `/openapi.json` on the deployed service; reads only the target URL given to it |
| `gen-stalwart.ts` | Added | Added by K1: generates the Stalwart administration types from the committed schema file; reads and writes local files only, no network |
| `checkSwPrecache.ts` | Added | Added with the service worker injectManifest switch: checks the built `dist/sw.js` precache (no HTML, no `config.js`); reads local build output only, no network |
| `designShots.ts` | Added | Starts a local server and takes design screenshots with Playwright against it; local processes and files only |
| `localSecrets.ts` | Added | Generates the local-only secret files that are never committed (`supabase/signing_keys.json`, `supabase/functions/.env`, `.env.e2e`); local files only, no network |
| `ghpages-deploy.mjs` | Removed | Pushes a build to GitHub Pages: a deploy path to a third party that the project drops (PRD); `ghpages:deploy` script and `prod-deploy` target removed with it |
| `supabase-remote-init.mjs` | Removed | Creates and links a remote Supabase project and writes tokens and keys to files; Supabase is removed (O3); `supabase:remote:init` script and make target removed with it |

### `.claude/hooks/` (local guards of the agent harness; rewritten or dropped by F2 and U2 where they mention Supabase)

| Item | Decision | Reason |
|---|---|---|
| `ensure-playwright-mcp.mjs` and its test | Removed | At every session start it ran `npm install` and `npx playwright install` in the background: unrequested network egress and package installation, against the pinned Playwright rule; also removed from `.claude/settings.json` |
| `test-on-edit.mjs` | Kept | PostToolUse hook: runs the vitest files colocated with the edited file within a 60 s budget; local only, no network |
| `bash-guard.mjs`, `circuit-breaker.mjs`, `block-docker-containers.mjs` (mentions Supabase, F2) | Kept | Deny-only guards on Bash; no network |
| `block-migration-writes.mjs` (Supabase migrations, F2) | Removed | Guarded `supabase/migrations/`, which no longer exists (CLN-1 P-D) |
| `block-orchestrator-merge.mjs`, `block-merger-without-review.mjs`, `block-promote-unmerged.mjs`, `block-wave-merger-promote.mjs`, `block-nested-orchestrator.mjs`, `block-duplicate-dispatch.mjs`, `enforce-dev-dispatch.mjs`, `force-foreground-orchestrator-dispatch.mjs`, `record-merger-stage.mjs` | Kept | Deny-only guards on agent dispatch and merge order; local state only |
| `restrict-documentator-bash.mjs`, `restrict-documentator-write.mjs` | Kept | Restrict an agent to a whitelist; deny-only |
| `check-typescript-shortcuts.mjs`, `format-on-write.mjs` | Kept | Local lint and format after a write (`format-on-write` runs the repo formatter through `execFileSync`) |
| `pre-pr-checks.mjs` | Kept | Runs the configured fast checks from `harness.config.json` before `gh pr create` or `git push`; commands come from the committed config (F2 rewrites them) |
| `validate-on-stop.mjs`, `e2e-on-feature-review.mjs` (uses the Supabase e2e script, F2), `record-review-verdict.mjs`, `completion-invariant.mjs` | Kept | Run the committed validation chain and record local verdict files |
| `setup-worktree.mjs`, `cleanup-worktree.mjs`, `cleanup-session.mjs`, `session-bootstrap.mjs`, `link-session-workspace.mjs`, `turn-complete.mjs`, `reinject-invariants.mjs`, `render-status.mjs` | Kept | Local git worktree and scratch-file handling under `/tmp` and the repo; no network |
| `lib/*.mjs` and `test/*.mjs` | Kept | Shared helpers and the tests of the kept hooks |

### `.claude/settings.json`

Kept, minus the `ensure-playwright-mcp` entry. It enables only the `typescript-lsp`
plugin, denies the GitHub write and merge tools, and sets two environment variables
(`ENABLE_LSP_TOOL`, `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`).

### `.claude/scripts/`, `.claude/adapters/`

Not in the F1 file list beyond `.claude/`; reviewed and kept for F2: `apply-migrations.mjs`,
`pending-deploys.mjs`, `e2e-smoke.sh` and `adapters/supabase` were Supabase-specific; all but
`pending-deploys.mjs` (now adapter-neutral and inert) were removed in CLN-1 P-D; `harness-monitor.mjs`, `harness-revert.mjs`,
`harness-statusline.mjs`, `check-config-sync.mjs` and `playwright-mcp.sh` are local only.

### Not in this parcel

`.claude/rules/` (F2); `.github/workflows/` (F2: check, deploy and `claude.yml`).
