-- Sluice API tokens. Only the SHA-256 digest of a token is stored: the token
-- itself is shown once at creation, so a copy of this file opens nothing.
-- Rows are kept after revocation so the audit trail can name the token.

create table api_tokens (
    id integer primary key autoincrement,
    name text not null check (length(name) between 1 and 80),
    scope text not null check (scope in ('read', 'write')),
    token_hash text not null unique check (length(token_hash) = 64),
    created_at integer not null,
    last_used_at integer,
    revoked_at integer
);
