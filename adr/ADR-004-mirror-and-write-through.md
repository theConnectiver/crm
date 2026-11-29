# ADR-004: Contact mirror with write-through to Stalwart

- **Date**: 2026-11-29
- **Status**: proposed (until the owner accepts it)
- **Source**: `docs/PRD.md` section 6

## Context

Contacts are owned by the Stalwart mail server (JMAP Contacts). The CRM needs them for lists, search and relations to deals, notes and tasks, and must stay usable when Stalwart is down.

## Decision

Keep a mirror table `contact_refs` (Stalwart id, state, mirrored fields, sync time). Stalwart wins for mirrored fields. A create or update goes to Stalwart first, then the mirror is updated from the response. Fields owned by the CRM are written locally. A delete writes an audit entry with a snapshot first, then destroys the card in Stalwart, then drops the mirror row. JSContact is mapped to mirror columns; unmapped fields are preserved. This also covers former ADR-005 (write-through).

## Alternatives

- Full local copy as authority: two sources of truth, and Stalwart would no longer be the owner.
- No mirror, live read per request: slow lists and no CRM access during an outage.
- Write locally, sync later: conflicts and silent loss on failure.

## Negative

- The mirror can lag up to 60 seconds and needs a reconciliation job.
- A Stalwart outage blocks contact writes; data owned by the CRM stays editable.
- Deletion is irreversible in Stalwart; the audit snapshot is the only record.
