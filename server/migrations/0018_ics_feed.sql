-- Read-only ICS feed (CA6). One live secret token per account, in the feed URL.
-- Only the SHA-256 digest is stored: the token is shown once at creation, so a
-- copy of this file opens nothing. Revoked rows stay for the audit trail.

create table ics_feed_tokens (
    id integer primary key autoincrement,
    account_id text not null,
    token_hash text not null unique check (length(token_hash) = 64),
    created_at integer not null,
    last_used_at integer,
    revoked_at integer
);

-- At most one live token per account: creating a new one revokes the old one.
create unique index ics_feed_tokens_live
    on ics_feed_tokens (account_id) where revoked_at is null;
