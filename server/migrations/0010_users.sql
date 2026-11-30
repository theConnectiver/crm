-- CRM users (R1). One row per Stalwart account allowed to sign in. Rows are
-- never created from the login page: the super admin comes from configuration
-- at startup, the others from the Administration module. No password is stored.

create table users (
    id integer primary key,
    stalwart_account_id text not null unique,
    email text not null unique,
    role text not null check (role in ('super-admin', 'user')),
    created_at integer not null
);

-- At most one super admin.
create unique index users_one_super_admin on users (role) where role = 'super-admin';

-- Stalwart bans the CRM address after 100 failed sign-ins in 24 hours. Every
-- authentication sent to Stalwart is recorded here (kept only when it failed or
-- is unresolved) so the CRM-wide budget survives a restart.
create table stalwart_auth_attempts (
    id integer primary key,
    at integer not null
);
create index stalwart_auth_attempts_at on stalwart_auth_attempts (at);
