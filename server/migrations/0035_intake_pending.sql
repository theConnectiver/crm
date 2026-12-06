-- HUB-11b: the intake queues of the two feed consumers (invitations, appointment
-- detection) move from memory to the database, so a restart loses nothing and a
-- burst of mail is worked off in bounded passes. Ids only: no header, no body.
-- `consumer` uses the words of intake_log.kind. Rows go with the user; a message
-- is queued once per consumer, and what was handled is in intake_log.

create table intake_pending (
    seq integer primary key autoincrement,
    user_id integer not null references users(id) on delete cascade,
    consumer text not null check (consumer in ('invitation', 'suggestion')),
    message_id text not null,
    attempts integer not null default 0 check (attempts >= 0),
    unique (user_id, consumer, message_id)
);

create index intake_pending_order_idx on intake_pending (user_id, consumer, seq);
