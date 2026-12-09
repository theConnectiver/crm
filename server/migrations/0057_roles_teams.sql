-- Teams and roles (CRM-7). A role is a permission set per entity (read, write,
-- delete) with a scope (own, team, all). A user without a role gets the default
-- role, which grants everything on every entity: existing users keep today's rights.
create table teams (
    id integer primary key,
    name text not null unique,
    created_at integer not null
);

create table roles (
    id integer primary key,
    name text not null unique,
    is_default integer not null default 0 check (is_default in (0, 1)),
    permissions text not null check (json_valid(permissions)),
    created_at integer not null
);
create unique index roles_one_default on roles (is_default) where is_default = 1;

alter table users add column role_id integer references roles (id);
alter table users add column team_id integer references teams (id) on delete set null;

insert into roles (name, is_default, permissions, created_at)
values ('Standard', 1, '{"*":{"read":"all","write":"all","delete":"all"}}', strftime('%s', 'now') * 1000);
