# ADR-018: French appointment detection uses `chrono-node`, pinned to 2.10.3, behind an in-house guard layer

- **Date**: 2026-12-04
- **Status**: proposed (until the owner accepts it)
- **Source**: `docs/PRD.md` section 15 (I4, decision D-I4, risk R-I3), parcel INT-6 of batch L36

## Context

A mail that says "rdv mardi 14h au bureau" should offer a calendar suggestion card (INT-7). The server reads the plain text of one message and returns candidates `{start, end?, allDay:false, title, place?, sourceSpan}` in Europe/Paris, relative to the message date. Parsing French dates and times (weekdays, "demain", "10 h 15", "le 12/12", "dans 2 jours") by hand is large and error prone, so the PRD names `chrono-node` (D-I4, `[SEC]`: it parses untrusted mail text). `.npmrc` sets `min-release-age=1`.

## Facts gathered (npm registry, 2026-12-04)

- `chrono-node` latest is `2.10.3`, published 2026-10-12 (53 days old, complies with `min-release-age`). Previous releases: 2.10.2 (2026-10-03), 2.10.1, 2.10.0 (2026-07).
- Licence MIT. `dependencies` is empty: no transitive package enters `server/node_modules`; the lockfile gains one entry. `sideEffects: false`, `engines.node >= 16`.
- Size: 8.8 MB unpacked in `node_modules` (it ships `src/`, an ESM and a CJS build with all locales); the ESM build we load is 1.2 MB. Only the `fr` parser is used. Server-side only, so no browser bundle effect.
- Measured here: a 64 KB mixed body is read in about 10 ms, pathological 100 KB inputs in under 100 ms (see `server/test/intake-appointments.test.ts`).

## Decision

- Add `chrono-node` with the exact version `2.10.3` (no caret) in `server/package.json`, lockfile committed. A bump is a reviewed change (read the release diff, check the date against `min-release-age`, re-run the corpus gates).
- One module, `server/src/intake/frenchAppointments.ts`, is the only importer, and it calls only `chrono.fr.parse`. Nothing from chrono reaches an API response: candidates are built from its components.
- The guard layer is ours and decides what becomes a card: an explicit hour is required; a date (weekday, day, "demain", "ce soir") or an intent word is required with it; past readings, "il y a N", "dernier", durations ("sous 48h"), invoices, opening hours and weekday ranges are refused; "10 h 15", "midi", "après-demain" and "mercredi 9" are rewritten before parsing; quoted lines, the signature and the quoted reply are blanked.
- Time zone: chrono is given the Paris offset of the message date and only its wall-clock components are read; "next week" and "next year" are resolved by our code, so results do not depend on the server's `TZ` (checked under UTC, Los Angeles, Tokyo and Paris).
- Bounds on untrusted input: text capped at 64 KB, 400 characters per sentence, 60 parsed sentences, 5 candidates, a 100 ms budget; only `text/plain` parts are read, HTML is never parsed.

## Alternatives

- Hand-written French parser: no dependency, but weeks of rules for weekdays, relative days, numeric dates and hours; the corpus shows many cases. Rejected.
- Other libraries (`sherlockjs`, `date-fns` parsing, LLM call): `sherlockjs` is unmaintained and English only; `date-fns` does not parse free text; an LLM call sends mail text outside and is neither deterministic nor free. Rejected.

## Negative

- Supply chain: one more package parses attacker-controlled text. It has no dependency and no I/O, which limits the exposure; an exact pin limits drift, but upstream fixes arrive only by a manual bump.
- Regex-heavy parsing of hostile input: a pathological string could be slow. Mitigated by the caps above and tested at 100 KB.
- Install weight: 8.8 MB on disk for one locale.
- Precision depends on our guard rules, not on chrono. The corpus is the framing author's own, so its figures are an order of magnitude; the held-out set (100 sentences) and, later, the 200 hand-labelled real mails (INT-16, D-I6) bound the real error rate.
- Known limit: a bare time with a day word but no intent word and no weekday ("ce soir à 18h", no verb) gives no card.

## Consequences

- Suggestion only: detection never creates an event; INT-7 shows the card and the user decides.
- INT-6 reviewers check: exact pin and lockfile, no other importer of `chrono-node`, text caps, `text/plain` only, route under `own-account`, 404 for another account's message.
