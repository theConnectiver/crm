# ADR: Teams and roles as permission sets enforced in the guard

## Status
Accepted (CRM-7).

## Context
Every signed-in user could read and write every record. The super-admin needs
to limit members per entity and per operation, over their own rows, their
team's rows, or all rows, without breaking existing users, OAuth/MCP tokens or
the route registry rules.

## Decision
- A role is a JSON permission set (`entity` or `*` -> read/write/delete -> `own|team|all`); a missing operation is denied. Tables `teams`, `roles`, and `users.role_id` / `users.team_id` (migration 0057).
- The seeded default role "Standard" grants `*` all/all/all and applies to every user with no role: nothing changes until the super-admin assigns a role. The super-admin bypasses roles.
- Enforcement is in `auth/guard.ts` (`enforceRole`), the one place every session and OAuth request passes, so an OAuth/MCP token acts with the delegating user's role and never more. Requirements come from the entity route, or from one table, `ROUTE_REQUIREMENTS` in `auth/roles.ts`; a role-checked route missing from the table needs full write rights (fail closed). `test/roles.test.ts` walks the route registry and asserts every such route is classified and answers 403 to a role granting nothing.
- Scope (own/team) is applied in `records/` (list filter on `owner_id`; get/patch/delete answer 404 outside scope; owner_id cannot be moved out of scope). Own and team scopes are refused for entities without an owner column.
- Every role, team or assignment change is audited in the same transaction.

## Consequences
API keys (Sluice tokens) have no user and keep their existing domain limits. Cross-entity routes (search, activity) require read on each entity they span rather than filtering rows by scope.
