-- CAL-2: public booking link. One live link per account. Only the SHA-256
-- digest of the token is stored (it is 256 random bits and shown once at
-- creation), so a copy of this file opens nothing. Revoked rows stay for the
-- audit trail.

create table booking_links (
    id integer primary key autoincrement,
    account_id text not null,
    token_hash text not null unique check (length(token_hash) = 64),
    title text not null check (length(title) between 1 and 100),
    duration_minutes integer not null check (duration_minutes between 15 and 120),
    created_at integer not null,
    revoked_at integer
);

create unique index booking_links_live
    on booking_links (account_id) where revoked_at is null;
