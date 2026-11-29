# ADR-003: One generic records API driven by entity metadata

- **Date**: 2026-11-29
- **Status**: proposed (until the owner accepts it)
- **Source**: `docs/PRD.md` section 6

## Context

The CRM must be configurable at runtime (custom fields, pipelines, views) and operated by an AI through an OpenAPI surface. Upstream has hand-written resources and code props.

## Decision

Expose one generic API, `/api/{entity}`, whose entities and fields come from metadata tables. Custom fields live in a JSON `custom_data` column validated against the metadata on every write. OpenAPI is generated from the route schemas and the metadata.

## Alternatives

- One typed route set per entity: explicit, but every new field needs a code change and a deploy.
- Entity-attribute-value table: flexible, but queries and validation become awkward.

## Negative

- Custom fields cannot be indexed natively; generated columns are deferred, which is acceptable for one user's data.
- A generic API is less self-descriptive; per-entity OpenAPI schemas generated from the metadata reduce the gap.
- Filter operators follow the `ra-core` `field@op` convention and leak into the public API.
