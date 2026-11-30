# ADR-015: Rebuild the whole interface on the Atomail design language, one shell for desktop and phone

- **Date**: 2026-11-30
- **Status**: proposed (until the owner accepts it)
- **Supersedes**: none (the visual part of the upstream Atomic CRM interface and of O7 is superseded)
- **Source**: `docs/PRD.md` section 13 (decisions E1 to E7 and E14), `docs/design/ui-spec.md`

## Context

A UI audit of production `dev` (commit b4d20c5, 1440 and 390 px, French and English locales) found P0 breakages: `/sales` answers 400, the `/#/configuration` route answers 404 in the UI and the `/api/configuration/1` call answers 400 on the server, the interface is English for any non-French browser, the mobile shell serves only 7 routes, and toasts are blocked by the CSP. It also found nested frames, doubled focus rings, hard-coded English strings and Supabase leftovers. The owner rejected the Atomic CRM interface as a whole and approved the Atomail mockup (Claude design canvas, 8 screens).

## Decision

- Every screen is rebuilt on the Atomail language written in `docs/design/ui-spec.md`. Screens the mockup lacks are derived in the same language. The mockup HTML is not copied into the repository.
- The stack stays (React, ra-core, shadcn-admin-kit, Tailwind). Tokens live in `src/index.css`; primitives in `src/components/ui/`.
- One responsive shell serves the same routes on desktop and phone. Brand shown: "Cosmo". Sidebar groups: Messagerie, CRM, Serveur, Outils.
- Default locale is French with no browser detection. Each screen owns one French catalogue file; the language parcel merges them.
- Screens without a server function (Antispam et système, Accès IA, Réglages) are delivered with real server functions; nothing fake is shown.
- A UI parcel is accepted only on the common criteria UA of `docs/MISSION.md` (screenshots at 1440 and 390 px, French only, one surface, one focus outline on the container, existing behaviour tests green).

## Alternatives

- Restyle Atomic CRM in place: rejected by the owner; the structure (frames, two-line header, mobile-only routes) is the problem, not the colours.
- A second front end beside ra-core: rejected, it doubles the surface and the data-provider work.
- Keep the mockup text "Atomail" and "Pocket ID": rejected, the brand is "Cosmo" and login is Stalwart (ADR-010).

## Negative

- Every screen is touched, so regressions in behaviour are the main risk. Mitigation: existing behaviour tests stay green in every parcel; a final recette parcel reruns the end-to-end specs.
- The mockup renders show placeholders instead of data, so the spec is the contract and conformity is judged on screenshots by the orchestrator.
- Shared files (shell, routes, catalogues) are changed by one parcel each; other parcels wait for them.
