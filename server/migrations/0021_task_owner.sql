-- Task owner (SV-TaskOwner, PRD 13 E15): D4 extended to tasks. A task has an
-- owner (a CRM user). Ownership is a field, not a right: visibility stays
-- "everyone sees everything". Same model as 0015_ownership.sql.

alter table tasks add column owner_id integer references users(id);

create index tasks_owner_id_idx on tasks (owner_id);

-- Backfill: every existing task goes to the super-admin. When that row does not
-- exist yet (it is created at the first login), the update touches nothing and
-- `ensureSuperAdmin` repeats the same backfill, idempotently, at login.
update tasks set owner_id = (select id from users where role = 'super-admin') where owner_id is null;
