# Spike D32: Courrier labels and masked addresses

Date: 2026-12-04. Parcel: PROBE-D32 (plan batch L35, "D32 probe M0"). Status: spike note, not a decision. Feeds the parcels E1, E2, A1, A2 of MISSION "Next" item 3.

## Verdict

- No Stalwart 1.2.1 was reachable. `e2e/multi-user/fixture/stalwart.ts` starts the repository's fake servers (`startFakeAuthServer`, `startFakeAdminServer`, `server/test/fixtures/jmap-mail-server.ts`), which know neither `Mailbox/set` with multi-membership semantics, nor `Identity/set` rules, nor `MaskedEmail/*`. No call could be run, so nothing below was observed on the wire. Every Stalwart behaviour is tagged [Certain] (read in this repository), [Likely] (RFC or generated schema, not exercised) or [Guessing].
- Labels: [Likely] build them as **mailboxes** (a label is a mailbox, a message carries several `mailboxIds`). Colours live in the CRM SQLite, not in Stalwart.
- Masked addresses: [Likely] Stalwart 1.2.1 has a native Fastmail-style `MaskedEmail` feature (permissions and a quota exist in the generated schema), but its JMAP surface is unproven here. Use it behind one server module; fall back to account aliases created by the admin client if the probe disproves it.

## Evidence read in this repository

- [Certain] Stalwart 1.2.1 schema pin: `server/src/stalwart/admin/generated/schema.json` (`meta.stalwartVersion` = `1.2.1`). It lists 21 `x:` objects (Account, Domain, MailingList, QueuedMessage and others). **There is no `x:MaskedEmail`, `x:Label` or `x:Mailbox` object**: neither feature is manageable through the admin object API.
- [Certain] `Permission` in `generated/types.ts` (line 61) contains `sysMaskedEmailGet`, `sysMaskedEmailCreate`, `sysMaskedEmailUpdate`, `sysMaskedEmailDestroy`, `sysMaskedEmailQuery`, and `StorageQuota` (line 71) contains `maxMaskedAddresses`, next to `maxMailboxes`, `maxEmailIdentities`, `maxFolders`. [Likely] reading: the server implements the Fastmail `MaskedEmail` JMAP object (capability `urn:ietf:params:jmap:masked-email`, methods `MaskedEmail/get`, `/set`), permission-gated per account, with a per-account cap in `UserAccount.quotas`. `jmapMetadataGet/Set` and `imapMetadata*` permissions also exist.
- [Certain] `UserAccount.aliases: Record<string, EmailAlias>` where `EmailAlias = {name, domainId, enable, description}` (`generated/types.ts` lines 929 to 947 and 1918 to 1956). Aliases are admin-object data on `x:Account`: only the administration key can write them. The fixture seeds one (`postmaster`, `stalwart.ts` lines 185 to 195), and the admin client `set("x:Account", {update})` writes them (`server/src/admin/accounts.ts` line 193).
- [Certain] The server holds one administration client; JMAP calls carry an explicit `accountId` (`client.ts` `mail()`, `submission()`). Every user action is performed by the server on the user's account after `mail/access.ts` and the route guard (`own-account`) decided. `JMAP_*` capability constants are in `server/src/stalwart/client.ts` lines 16 to 20; there is none for masked email, and the client refuses a server lacking a required capability (lines 345 to 349).
- [Certain] Mail actions are a closed patch list (`server/src/mail/jmap/messageActions.ts`): `ALLOWED_KEYWORDS` = `$seen $flagged $answered $forwarded $junk $notjunk`, plus `mailboxIds/<id>` patches (`assertClosedPatch`). Actions: markRead, markUnread, flag, unflag, move, archive, trash, destroy. Routes: `POST /api/mail/accounts/:accountId/messages/actions`, `GET .../mailboxes`. A custom keyword is currently a 400 by design.
- [Certain] `Mailbox` type carries `id, name, parentId, role, sortOrder, totalEmails, unreadEmails, isSubscribed` (`server/src/mail/jmap/mailbox.ts`); `createMailbox`, `updateMailbox`, destroy exist (`jmap/folders.ts`, `Mailbox/set`). Identities: `listIdentities` via `Identity/get` and a "never a free `from`" rule (`server/src/mail/submit/identities.ts`); a wildcard identity is skipped. `Identity/set` is already used for signatures (`server/src/settings/signature.ts`, line 108).
- [Certain] UI is already planned: `UX-Mail` (MISSION line 293) names "labels" and a "hidden addresses panel"; E21 (PRD line 300) requires icon-only actions with one icon per action.

## 1. Labels

### Options (RFC 8621; section numbers [Likely], not checked against the RFC text)

| | Mailboxes as labels | Keywords as labels |
|---|---|---|
| Model | Mailbox per label; `Email.mailboxIds` holds several ids (section 2 [Likely]: an Email is in one or more Mailboxes) | Custom keyword per label in `Email.keywords` (section 4.1.1 [Likely]); no list of labels exists server side |
| Label list, rename, delete | `Mailbox/get`, `Mailbox/set` update `name`, destroy (`onDestroyRemoveEmails` [Likely] is needed when non-empty) | None: the list is whatever keywords were seen; rename = patch every email |
| Counts per label | `totalEmails`, `unreadEmails` free | Needs `Email/query` per keyword (`hasKeyword`) |
| Query | `Email/query` filter `inMailbox` (already used by `server/src/mail/jmap/email.ts` line 66) | `hasKeyword` filter (section 4.4.1 [Likely]) |
| IMAP clients | Each label is a folder, the same message shows in several folders (Stalwart stores one message, N mailbox memberships) [Likely]. Matches Gmail's IMAP view | IMAP flags; many clients ignore or cap user flags; keywords are not listed as folders |
| Fit with this repo | `Mailbox` type, routes and `move` patch exist; a copy is a `mailboxIds/<id>: true` patch (already allowed by `assertClosedPatch`) | Needs a new keyword allow-list, and an index we do not have |
| Drag and drop | Drop onto a label = add `mailboxIds/<label>` | Drop = add keyword; also easy |

Recommendation [Likely]: **mailboxes**. A label is a Mailbox without a JMAP role whose `parentId` is a reserved parent folder (name `Étiquettes`, created on first label, hidden in the folder tree) so labels stay separate from real folders in every IMAP client. Drop on a label adds `mailboxIds/<label>` and keeps the existing memberships; "move" keeps its current meaning (swap folder). Removing a label from a message is `mailboxIds/<label>: null`; a message must keep at least one mailbox (RFC 8621 section 4.6 [Likely] `invalidProperties`), which holds because a label is always added next to a real folder. An unconfirmed point: whether Stalwart 1.2.1 refuses duplicate names or mailbox depth, bounded by `maxMailboxes` and `maxFolders` quotas (`StorageQuota`) [Likely].

Why not keywords: no label registry, no counts, and a keyword set is lost on a client that rewrites flags. Keywords remain right for the existing four flags only.

### Colour storage

Stalwart stores no colour: a Mailbox has no colour property in RFC 8621 and none in the pinned schema (no `x:Mailbox` object). `jmapMetadata*` permissions exist but are an unproven channel [Guessing]. Recommended: a CRM SQLite table keyed by `(stalwart_account_id, mailbox_id)`, written by the server only, joined into the `GET .../mailboxes` answer. Orphans (mailbox destroyed from another client) are dropped on read; a colour defaults to a stable hash palette so an unmapped label still renders. Other IMAP clients see the names only; colours are CRM-only, which is acceptable and must be stated in the UI help.

### Sync with other IMAP clients

[Likely] Both directions work for mailbox labels: a label created in the CRM shows as a folder `Étiquettes/<name>` in IMAP; a folder created in an IMAP client under another parent is a normal folder, not a label (the reserved parent is the discriminator). A rename in an IMAP client changes the name for the CRM on the next `Mailbox/get`. The CRM has no change feed yet (spike PUSH: no `Mailbox/changes`), so the list is re-read on screen open and after each action, as today.

## 2. Masked addresses

### Mechanisms

| | Native MaskedEmail (Fastmail extension, `urn:ietf:params:jmap:masked-email`) | Admin-created account aliases (`x:Account.aliases`) |
|---|---|---|
| Evidence | Permissions `sysMaskedEmail*` and quota `maxMaskedAddresses` in `generated/types.ts`; no object in `schema.json` | `UserAccount.aliases`, `EmailAlias` type; fixture seeds one |
| Create | `MaskedEmail/set` create with `description`, `forDomain`, optional `emailPrefix`, `state` (`pending`, `enabled`, `disabled`, `deleted`); the server returns `email` [Likely, Fastmail spec; Stalwart variant unverified] | `set("x:Account", {update: {id: {aliases: {<k>: {name, domainId, enable, description}}}}})` by the admin client only |
| Who may create | The user's own JMAP session, if the permission is granted; here the server calls on the user's behalf with the admin key and an `accountId`, after the `own-account` guard, so "the user" is always the CRM route, never a direct Stalwart login [Certain for the transport, Likely for acceptance of an admin-key call on a user's account] | Admin client only (this repo's admin key); same CRM route as caller |
| Limit | Per account: `quotas.maxMaskedAddresses` [Likely] | None found; a CRM-side cap is needed |
| Disable | `state: "disabled"` (mail is rejected or dropped, address kept) | `enable: false` on the alias entry (`EmailAlias.enable`) [Certain: field exists] |
| Delete | `state: "deleted"` (Fastmail: kept as tombstone, not reusable) | Remove the entry from `aliases` |
| Random address | Server generates `<word><digits>@domain` | The CRM must generate the local part (collision check against `Account` and `MailingList` addresses) |
| Reply from it | The identity is not created automatically; `Identity/set` create with `email: <masked>` [Likely] | Same: `Identity/set` create with `email: <alias>`, accepted only if the address belongs to the account [Likely] |

Decision proposal [Likely]: implement a server module `server/src/mail/masked/` with a single interface (`list`, `create`, `setState`, `remove`) and a first implementation on **account aliases** (the only path proven by generated types and a fixture today), switching to native MaskedEmail if the probe M0 below shows it works for a user account over the admin key. Reason: the aliases path needs no new capability and exercises the existing fake admin server; the native path would add a capability constant and a client method that the fake servers do not model.

Replying from the alias: the composer lists identities from `Identity/get` (`identities.ts`), and `requireIdentity` refuses any other id with 403. So a masked address becomes usable as a sender only after an `Identity/set` create `{email, name}` on the account; its removal must destroy that identity first (otherwise `requireIdentity` keeps accepting a dead address). Stalwart rejecting an identity whose address is not an account address or alias is [Likely]; if it accepts any address, the server module must itself refuse any address not in its own masked list (it already controls every call).

Inbound: mail to the alias lands in the account inbox. To show "which masked address received this", read the `To` header (`Email/get` `to`) and match against the masked list; no Stalwart feature needed. Disabled state on the alias path stops delivery (the entry is `enable:false`) [Likely].

### Probe M0 (to run on the production-like Stalwart, one disposable account)

1. `GET /jmap/session` with the admin key: record whether `capabilities` contains `urn:ietf:params:jmap:masked-email`.
2. If present: `MaskedEmail/set` create on the disposable `accountId`, then `get`, `state: "disabled"`, `state: "deleted"`; record the exact answer and any `forbidden`/`overLimit`.
3. Admin update of `x:Account` adding an alias, then SMTP-deliver a message to it and `Email/query` the inbox; set `enable:false`, resend, record the SMTP reply.
4. `Identity/set` create with the alias, then `EmailSubmission/set` from it, and read the received `From`.
5. `Mailbox/set` create a mailbox under a parent; `Email/set` patch `mailboxIds/<a>: true` keeping the inbox; `Email/get` shows two ids; check the IMAP `LIST` and `FETCH` of both folders.

## 3. Recommended design

### Data model (server SQLite, next free migration number after `0023_push.sql`)

- `mail_label_colors(stalwart_account_id text, mailbox_id text, color text, primary key (stalwart_account_id, mailbox_id))`, `color` a closed palette key, not free CSS.
- Masked addresses: no table if the native mechanism is used (Stalwart holds them). With the aliases path, an `mail_masked_addresses(stalwart_account_id, alias_key, address, identity_id, label, created_at, primary key (stalwart_account_id, alias_key))` table, because `description` alone is a weak ledger and the identity id must be remembered for removal. The write order is: Stalwart alias, then identity, then row; the inverse on removal; a failure leaves the row for a retry job, audited like other admin writes.

### Server routes (all under the `own-account` guard; the super-admin acts on a chosen mailbox as for mail today)

- `GET /api/mail/accounts/:accountId/labels` (labels with colour and counts, from `Mailbox/get` plus the table).
- `POST /api/mail/accounts/:accountId/labels` `{name, color}`; `PATCH .../labels/:id` `{name?, color?}`; `DELETE .../labels/:id` (messages stay in their other mailboxes; only the label goes).
- Extend `POST .../messages/actions` with `addLabel` and `removeLabel` (`{ids, labelId}`), built as `mailboxIds/<id>` patches inside `messageActions.ts` after checking `labelId` is a label mailbox of that account; the closed patch list is unchanged.
- `GET/POST /api/mail/accounts/:accountId/masked`, `PATCH .../masked/:id` `{state: "enabled"|"disabled"}`, `DELETE .../masked/:id`. `POST` takes `{label, forDomain?}` only; the address is always server generated.
- Undo support: `addLabel` is undone by `removeLabel` with the same ids; a disabled alias by `enable: false`; a created label by delete. A masked-address delete is the one non-reversible call (Fastmail tombstone), so the UI performs `disabled` immediately and a real delete only after the undo toast expires (server route `DELETE` stays, called by the client at expiry).

### UI behaviour (owner rules)

- Drag a message (or a selection) from the list onto a label in the left pane: calls `addLabel`, no dialog, an undo toast "Étiquette ajoutée" with an Annuler button; the same drop onto a folder calls `move`. A label already on the message shows as a chip and the drop is a no-op toast.
- No keyboard shortcut is proposed (owner rule). The French strings "Étiquettes", "Étiquette ajoutée" and "Annuler" are runtime UI values, not committed copy; this note itself is English.
- 1 action = 1 icon (E21): add label (tag icon), remove label (tag-off), create masked address (mask icon), disable (pause) and delete (trash) each get a distinct entry in `actionIcons.ts`; name in tooltip and accessible name; no text buttons. The duplicate-icon test must pass with these.
- No confirmation anywhere: create, rename, colour change, disable and delete all act at once with an undo toast. The delete of a label asks nothing because it never touches messages.
- Colour is picked from the palette in a popover on the label entry. Hidden-address panel (UX-Mail) lists address, label, state and a copy icon; the composer's "From" offers masked addresses that have an identity.

## 4. Risks

| Id | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| D1 | Stalwart 1.2.1 lacks the `MaskedEmail` JMAP object or refuses an admin-key call on a user's account | Medium | Medium | Alias path first; probe M0 decides |
| D2 | Stalwart refuses an `Identity/set` for an alias address, or accepts any address | Medium | High (spoofed sender) | Server module checks the address against its own masked list before `Identity/set` and before send (`requireIdentity` stays) |
| D3 | A label as a folder shows twice in other IMAP clients (folder tree clutter) | High | Low | Reserved parent `Étiquettes`; documented |
| D4 | A message can be dropped into zero mailboxes by `removeLabel` | Low | High (data loss) | The server refuses a removal that would leave no mailbox (RFC 8621 4.6 [Likely]) and answers 409 |
| D5 | `maxMailboxes` / `maxMaskedAddresses` quotas hit | Medium | Low | Show the 4xx as a French message; document the default |
| D6 | Colour table orphaned or divergent after external rename or delete | Medium | Low | Join on read, drop orphans |
| D7 | Alias or masked write succeeds in Stalwart but the CRM row fails (or the reverse) | Medium | Medium | Ordered writes, audit before write (as SV-Server), retry job |
| D8 | Spam or enumeration through unlimited masked creation | Low | Medium | CRM-side cap per account, rate limit on the route |
| D9 | All Stalwart behaviour is unverified; fake servers will pass tests the real one fails | High | Medium | Probe M0 parcel is first; its answers get recorded in this note before E1 and A1 merge |

## 5. Parcels (for the plan amendment, batches after L35)

| Id | Objective | Files | Acceptance test | Deps | Size |
|---|---|---|---|---|---|
| D32-M0 | Run probe M0 steps 1 to 5 on a real Stalwart (operator-assisted), record the answers in this note, decide mailbox labels and the masked mechanism | `docs/spikes/d32-labels-masked.md` | Note updated with the 5 observed request and response pairs and a decision line | none | S |
| D32-E1 | Labels server: colours table, `labels` routes, `addLabel` and `removeLabel` actions, reserved parent, last-mailbox refusal | `server/migrations/00NN_mail_labels.sql`, `server/src/mail/jmap/labels.ts`, `server/src/mail/jmap/messageActions.ts`, `server/src/mail/routes/labels.ts`, tests | Fixture round trip: create label, add to a message (two `mailboxIds`), remove, delete label with messages kept; removal of the last mailbox answers 409; another user's account 403 under `applyPolicy` | D32-M0 | M |
| D32-E2 | Labels UI: label list with colour popover, drag and drop a message onto a label, undo toast, icons | `src/components/atomic-crm/mail/**`, `misc/actionIcons.ts` | Playwright: drag a message onto a label, chip appears, undo toast removes it; no confirmation dialog; duplicate-icon test green | D32-E1, UX-Mail, UX-IconActions-1 | M |
| D32-A1 | Masked addresses server: module `server/src/mail/masked/` (list, create, setState, remove), identity create and destroy, cap, audit, routes | `server/src/mail/masked/**`, `server/src/mail/routes/masked.ts`, migration if alias path, tests | Fixture round trip: create returns a generated address, an identity exists, disable then delete removes both; address not in the list refused as sender (403); non-owner 403 | D32-M0 | M |
| D32-A2 | Masked addresses UI: hidden-address panel, create, disable, delete with undo, composer From selection | `src/components/atomic-crm/mail/**` | Playwright: create an address, it appears and is selectable in the composer, disable shows state, delete shows undo toast and removes after expiry | D32-A1, UX-Mail | M |
