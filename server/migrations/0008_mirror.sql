-- Contact mirror sync (C2): one row that remembers where the incremental
-- sync stands and how the last attempts went. `state_token` is the Stalwart
-- ContactCard state to pass to `ContactCard/changes`; NULL means the next
-- cycle starts with a full import.

create table sync_state (
    id integer primary key check (id = 1),
    state_token text,
    last_attempt_at text,
    last_success_at text,
    last_full_sync_at text,
    last_reconcile_at text,
    consecutive_failures integer not null default 0,
    -- Error class and message only: never card content, never the token.
    last_error text,
    -- Deletions the safety threshold kept back and a forced repair has not yet applied.
    deletions_held integer not null default 0,
    -- Last drift report (ids and field names only), as JSON.
    last_drift_json text check (last_drift_json is null or json_valid(last_drift_json))
);

insert into sync_state (id) values (1);
