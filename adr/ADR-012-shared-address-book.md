# ADR-012: Contacts in a shared Stalwart address book, the CRM mirror is a cache

- **Date**: 2026-11-30
- **Status**: proposed (until the owner accepts it)
- **Supersedes**: none. Amends ADR-004: the write-through and audited-delete rules stay, the mirror becomes a cache with an address book id.
- **Source**: `docs/PRD.md` section 12.5 (Amendment 2026-11-29), `docs/spikes/V1-internal-auth-access.md` section B(d)

## Context

The owner wants one address book that every user sees, with the contacts of the CRM. Users also keep their own mailboxes and calendars in Stalwart. Two designs were possible: one copy of the contacts per user, which the CRM would keep in step, or one address book in Stalwart shared with the accounts.

Spike V1 section B(d) proved the second design: with the administration key and the owner's `accountId`, the owner created an address book with `shareWith` for a second account. The second account, signing in with its own app password, saw the book with read and write rights and read the card the owner had added. The rights granted were read and write, without delete or share.

## Decision

- The shared address book is one Stalwart address book, created with the administration key and shared with the accounts that need it at account creation.
- The CRM mirror (ADR-004) stays as a cache and as an index of CRM data. Each mirrored contact keeps its `stalwart_id` and the address book id. Write-through and audited delete from ADR-004 are kept unchanged.
- Per-user copies of the contacts are not made.

## Alternatives

- Per-user address books copied by the CRM: rejected. It duplicates every contact and needs a sync that can drift. The owner decided against per-user copies (rule D5 in the amendment).
- Contacts only in the CRM database: rejected. The phones must read the same contacts through CardDAV (ADR-014), and Stalwart already serves CardDAV (proven in V1 B(c)).
- A share granted per card: not tested by V1; V1 only shared a whole book (B(d)), so the rights are set on the whole book.

## Negative

- Sharing rights must be granted when an account is created. Hypothesis, not tested by V1: an account created without them would not see the shared book, so the Administration module must grant them (parcel AD1 and AD3). V1 tested only `shareWith` on an address book that already existed.
- Rights are only as fine as Stalwart sharing allows: the book is read and write for the shared accounts. Ownership of a contact (who may change it in the CRM) is a CRM field, not a Stalwart right, so the CRM guard must enforce it.
- The shared book is visible to every account it is shared with, so a contact is not private to its owner. This is the intended behaviour of the shared book and must be explained to users.
