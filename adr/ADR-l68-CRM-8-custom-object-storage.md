# ADR l68-CRM-8: storage model of custom objects

## Status

Accepted.

## Context

The super-admin must define objects beyond contacts, companies and deals (name,
French label, typed fields), and every user must fill, link and search records.
The schema is fixed at migration time, so one table per object is not possible.

## Decision

- `custom_objects` holds the definition; its `fields` column is a JSON array of
  `{key, label, type, required, options, target}` with types text, number, date,
  choice and link (target: contact, company or deal).
- `custom_records` is one table for every object: `object_id`, `owner_id`,
  `title` (first text field, used by lists and search) and `data` (JSON object of
  the non-link values).
- Link values live in `custom_record_links` (record, field, target type, target
  id), not in `data`: they can be queried by target, and they stay out of the
  search index. The target is polymorphic, so triggers on contact_refs,
  companies and deals delete the links of a removed target.
- Search: `custom_records` is slot 6 of `search_fts` (title as name, values as
  content), kept by triggers and by `rebuildSearchIndex`.
- Routes: `/api/objects` (definitions, writes need the super-admin) and
  `/api/objects/:key/records` (any user). The OAuth scope is `settings` for
  definitions and `contacts` for records. MCP tools come from the routes.
- Ownership follows the other entities: a field, everyone sees everything, only
  the super-admin assigns a record to another user. Deleting a user hands the
  records to the super-admin.
- Field keys and types are immutable once defined; deleting an object with
  records needs `confirm=true` and writes one audit entry with the count.

## Consequences

- No per-object index on values: filtering is by title and by link only.
- Changing a field type needs a new field, which keeps stored values valid.
