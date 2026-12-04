-- HUB-2: the private per-user mail index (PRD 17, D-H3, D-H4). Metadata only:
-- no body, no preview, no header dump. Every row belongs to one user and is
-- reachable only through server/src/mail/index/mailScope.ts. The tables are a
-- rebuildable cache of the mailbox: they can be dropped and refilled, and they
-- are not entities (no records route, no export). `contact_id` is never stored.

create table mail_index (
    user_id integer not null references users(id) on delete cascade,
    email_id text not null,
    thread_id text,
    received_at integer not null,
    direction text not null check (direction in ('in', 'out')),
    mailbox_role text,
    subject text not null default '' check (length(subject) <= 200),
    has_attachment integer not null default 0 check (has_attachment in (0, 1)),
    sender_verified integer check (sender_verified in (0, 1)),
    primary key (user_id, email_id)
) without rowid;

create index mail_index_user_received_idx on mail_index (user_id, received_at desc);
create index mail_index_user_thread_idx on mail_index (user_id, thread_id);

create table mail_party (
    user_id integer not null,
    email_id text not null,
    role text not null check (role in ('from', 'to', 'cc')),
    address_norm text not null,
    primary key (user_id, email_id, role, address_norm),
    foreign key (user_id, email_id) references mail_index(user_id, email_id) on delete cascade
) without rowid;

create index mail_party_user_address_idx on mail_party (user_id, address_norm);

create table mail_correspondent (
    user_id integer not null references users(id) on delete cascade,
    address_norm text not null,
    message_count integer not null check (message_count > 0),
    last_at integer not null,
    primary key (user_id, address_norm)
) without rowid;

create table mail_index_state (
    user_id integer primary key references users(id) on delete cascade,
    cursor text,
    backfill_pos text,
    updated_at integer not null
);
