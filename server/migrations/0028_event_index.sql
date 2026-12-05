-- HUB-5: the private per-user event index (PRD 17, D-H4). Metadata only: no
-- description, no location, no body. Every row belongs to one user and is
-- reachable only through server/src/calendar/eventIndex.ts. The tables are a
-- rebuildable cache of the calendar: they can be dropped and refilled, and
-- they are not entities (no records route, no export). `contact_id` is never
-- stored.

create table event_index (
    user_id integer not null references users(id) on delete cascade,
    uid text not null,
    jmap_id text,
    start_at integer not null,
    end_at integer not null,
    title text not null default '' check (length(title) <= 200),
    organizer text not null default '',
    primary key (user_id, uid)
) without rowid;

create index event_index_user_start_idx on event_index (user_id, start_at desc);
create index event_index_user_jmap_idx on event_index (user_id, jmap_id);

create table event_attendee (
    user_id integer not null,
    uid text not null,
    address_norm text not null,
    primary key (user_id, uid, address_norm),
    foreign key (user_id, uid) references event_index(user_id, uid) on delete cascade
) without rowid;

create index event_attendee_user_address_idx on event_attendee (user_id, address_norm);

create table event_index_state (
    user_id integer primary key references users(id) on delete cascade,
    cursor text,
    reconciled_at integer,
    updated_at integer not null
);
