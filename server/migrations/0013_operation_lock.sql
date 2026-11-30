-- Operation locks (C4): a long operator command (the address book migration)
-- takes a named lock so the sync pass skips its turn while it runs. A lock
-- expires, so a crashed command cannot block the sync for ever.
create table operation_lock (
    name text primary key,
    held_at text not null,
    expires_at text not null
);
