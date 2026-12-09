-- One row per iMIP REQUEST sent to an outside guest (CAL-3). The unique key is
-- what makes the send exactly-once: a row is claimed before the mail is
-- submitted, so an approval replayed twice cannot send twice.
create table imip_sends (
    id integer primary key autoincrement,
    uid text not null,
    sequence integer not null,
    recipient text not null,
    status text not null default 'sending'
        check (status in ('sending', 'sent', 'failed')),
    pending_action_id integer,
    created_at integer not null,
    sent_at integer,
    unique (uid, sequence, recipient)
);
