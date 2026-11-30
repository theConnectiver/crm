# ADR-016: CI in two lanes (CircleCI light and scoped, GitHub Actions heavy on demand), Haiku fallback, deployment from `main` only

- **Date**: 2026-11-30
- **Status**: proposed (until the owner accepts it)
- **Supersedes**: the single `check` workflow of parcel F2 as the only gate; the Dokploy branch `dev` of OP2 and of objective O10
- **Source**: `docs/PRD.md` section 13 (decisions E8 to E13), CI framing note of 2026-11-30

## Context

The GitHub `check` workflow produced no run after 2026-11-29 20:06 UTC (pull requests #43 to #47 had none); the cause is not readable from the sessions. The repository is public, owned by a user account, and is not a CircleCI project. Until 2026-11-30 16:36 UTC every merge into `dev` deployed to production through Dokploy.

## Decision

- CircleCI is the light lane: lint, types, unit tests, build, server typecheck and tests. It runs on pushes to `dev` and on pull requests into `dev`, and tests only the files modified (affected-files scoping): modified test files and tests that import a modified source file, never the whole suite; a lockfile or configuration change runs typecheck and build only (E13). Images are pinned by digest, no third-party orb, no secret, fork pull requests off.
- GitHub Actions is the heavy lane, by manual dispatch only (Docker, e2e), with a zone input, a timeout of 30 minutes or less, read-only permissions and pinned actions.
- Haiku 5.5 test sessions are the fallback when CircleCI credits or GitHub minutes run out; the pull request says so.
- Production deploys from `main` only. The principal orchestrator promotes `dev` to `main`, with a database backup before each production deploy. The Dokploy application tracks `main` (switched on 2026-11-30 at 16:36 UTC).
- The earlier plan of 20 pull requests of proof before switching the gate is dropped.

## Alternatives

- Everything on CircleCI: rejected, Docker and e2e cost more credits and fit a manual lane.
- Everything on GitHub Actions: rejected, the owner already runs CircleCI and Actions is currently stopped.
- Keep the Haiku session as the only gate: rejected, it is slow and costly for every pull request.
- Full suite on every change: rejected by the owner (decisions E10 and E13).

## Negative

- Scoping can miss a regression in an untouched module (risk R16). Mitigation: the heavy lane can run the full e2e before a promotion.
- Credits are finite and the CircleCI plan is not yet read (operator parcel OPC2); the Haiku fallback covers the gap.
- Two systems need a written split of duties; parcel CI5 writes it in `docs/OPERATIONS.md`.
