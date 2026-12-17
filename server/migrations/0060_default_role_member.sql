-- SEC-2. The default role granted everything on every entity to any user without a
-- role, so every new account had full rights. Pin existing role-less users to
-- "Standard" (their rights do not change), then make the default a least-privilege
-- "Member": deny by default. Only the business records the user owns (scope own),
-- no administration entity (users, organizations, tags) and no wildcard. An admin
-- widens the rights explicitly.
update users
set role_id = (select id from roles where name = 'Standard')
where role_id is null;

update roles set is_default = 0 where is_default = 1;

insert into roles (name, is_default, permissions, created_at)
values (
    'Member',
    1,
    '{"contacts":{"read":"own","write":"own","delete":"own"},"companies":{"read":"own","write":"own","delete":"own"},"deals":{"read":"own","write":"own","delete":"own"},"tasks":{"read":"own","write":"own","delete":"own"},"contact_notes":{"read":"own","write":"own","delete":"own"},"deal_notes":{"read":"own","write":"own","delete":"own"}}',
    strftime('%s', 'now') * 1000
);
