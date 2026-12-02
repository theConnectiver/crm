-- Web Push (PUSH-1, PRD 14): browser subscriptions, per-user trigger switches,
-- trigger cursors and a sent-key ledger for idempotency. Timestamps are ISO
-- text, as the spec for these tables states.

create table push_subscriptions (
    id text primary key,
    user_id integer not null references users(id) on delete cascade,
    endpoint text not null unique,
    p256dh text not null,
    auth text not null,
    user_agent_label text,
    created_at text not null,
    last_success_at text,
    failure_count integer not null default 0
);

create index push_subscriptions_user_id_idx on push_subscriptions (user_id);

create table push_prefs (
    user_id integer primary key references users(id) on delete cascade,
    mail integer not null default 1,
    invitation integer not null default 1,
    reminder integer not null default 1,
    overdue integer not null default 1
);

create table push_cursors (
    user_id integer not null references users(id) on delete cascade,
    kind text not null,
    state text not null,
    updated_at text not null,
    primary key (user_id, kind)
);

create table push_sent (
    user_id integer not null references users(id) on delete cascade,
    key text not null,
    sent_at text not null,
    primary key (user_id, key)
);
