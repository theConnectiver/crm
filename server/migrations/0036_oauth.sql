-- OAuth 2.1 authorization server (MCP-1/2). Public clients registered
-- dynamically (RFC 7591); a grant is one user's consent to one client for a
-- set of scopes; codes and tokens hang off the grant, so revoking the grant
-- ends everything issued under it. Secrets (codes, tokens) are stored as
-- SHA-256 digests only: they are 256 random bits, so no salt is needed.

create table oauth_clients (
    client_id text primary key,
    client_name text not null,
    redirect_uris text not null check (json_valid(redirect_uris)),
    created_at integer not null
);

create table oauth_grants (
    id integer primary key autoincrement,
    user_id integer not null references users(id) on delete cascade,
    client_id text not null references oauth_clients(client_id) on delete cascade,
    scopes text not null,
    resource text,
    created_at integer not null,
    revoked_at integer
);

create index oauth_grants_user_idx on oauth_grants (user_id);

create table oauth_codes (
    code_hash text primary key,
    grant_id integer not null references oauth_grants(id) on delete cascade,
    code_challenge text not null,
    redirect_uri text not null,
    expires_at integer not null,
    used_at integer
);

create table oauth_tokens (
    id integer primary key autoincrement,
    grant_id integer not null references oauth_grants(id) on delete cascade,
    kind text not null check (kind in ('access', 'refresh')),
    token_hash text not null unique,
    created_at integer not null,
    expires_at integer not null,
    -- A refresh token is used once: rotation sets this, a second use is a replay.
    used_at integer,
    last_used_at integer
);

create index oauth_tokens_grant_idx on oauth_tokens (grant_id);
