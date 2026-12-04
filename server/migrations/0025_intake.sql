-- Intake (INT-3, PRD 15 I2 and I7): what the server did on its own with the
-- invitations that reached a user's mailbox. Every table belongs to one user and
-- is removed with the user.

-- Per-user switch (D-I2): no row means on.
create table intake_prefs (
    user_id integer primary key references users(id) on delete cascade,
    auto_invitations integer not null default 1 check (auto_invitations in (0, 1))
);

-- One cursor per user for the temporary invitation trigger (HUB-11 removes it
-- when the shared feed takes over).
create table intake_cursors (
    user_id integer not null references users(id) on delete cascade,
    kind text not null,
    state text not null,
    updated_at text not null,
    primary key (user_id, kind)
);

-- One row per message handled, so a message is never handled twice.
-- `kind` leaves room for the suggestions of INT-7; `action` says what happened.
create table intake_log (
    id integer primary key autoincrement,
    user_id integer not null references users(id) on delete cascade,
    kind text not null check (kind in ('invitation', 'suggestion')),
    message_id text not null,
    uid text,
    sequence integer,
    action text not null check (
        action in ('inserted', 'updated', 'cancelled', 'skipped', 'failed', 'dismissed', 'suggested')
    ),
    reason text,
    event_id text,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    unique (user_id, kind, message_id)
);

create index intake_log_uid_idx on intake_log (user_id, uid);
