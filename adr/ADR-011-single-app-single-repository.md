# ADR-011: One application and one repository, Atomail frozen and ported by rewrite

- **Date**: 2026-11-30
- **Status**: proposed (until the owner accepts it)
- **Supersedes**: none
- **Source**: `docs/PRD.md` section 12.5 (Amendment 2026-11-29), `docs/provenance.md`

## Context

Atomail, the mail client used so far, is a separate application. The amendment merges it into the CRM, which then has five modules (CRM, Mail, Calendar, Contacts, Administration) and several Stalwart accounts as users. Two applications would need an API between them, a second login and a second deployment for one user.

Spike V1 (`docs/spikes/V1-internal-auth-access.md`) ran from one temporary container on the Stalwart internal network, standing in for the CRM server. Every check that touches another account (mail, calendar, contacts, shared address book) was made with one administration key from that single place. The design only works if the CRM server is the one place that talks to Stalwart, so a second application would need its own copy of that access.

## Decision

- The CRM is one application in one repository (this one). Atomail is not extended and is frozen: no new feature is built in it.
- Reusable bricks of Atomail (transport, parsing, JMAP helpers) are ported by rewrite into the CRM, never copied. Each port is recorded in `docs/provenance.md` with the Atomail commit `daaffef12b44e051f9f586d469d08f7f6ebcc590`. Nothing has been copied yet.
- Modules are folders of one server and one front, sharing the authorization guard (parcel A3) and the Stalwart client (parcel K1).

## Alternatives

- Two applications linked by an API (Atomail stays, the CRM calls it): rejected, the second application would need its own login and its own access to Stalwart, which doubles the surface that must be closed on the Internet.
- Keep Atomail alive next to the CRM: rejected for the same reason, and it leaves two code bases to secure.
- Copy Atomail's code into the CRM: rejected by the provenance rule (copy only by rewrite, with a recorded commit and a licence check).

## Negative

- The CRM code base grows: five modules in one application (about 15,000 lines today, more after the port). Mitigation: one folder per module and the file-size limits of `.claude/rules/coding-style.md`.
- The port costs more than a copy. Accepted, because the provenance rule forbids copying without a licence check, and the licence of the Atomail commit is not yet confirmed (`docs/provenance.md`).
- One deployment carries every module: a failure in the mail module can stop the release of the CRM module. Mitigation: the global guard and the per-module tests run on every change.
