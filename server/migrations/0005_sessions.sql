-- UI sessions and in-flight OIDC logins. Only digests of secrets are stored:
-- a copy of this file lets nobody impersonate the owner.

create table sessions (
    id_hash text primary key,
    subject text not null,
    email text not null,
    created_at integer not null,
    last_seen_at integer not null
);

-- One row per login attempt; deleted on first use, so a state replays once at most.
create table oidc_flows (
    state_hash text primary key,
    nonce text not null,
    code_verifier text not null,
    created_at integer not null
);
