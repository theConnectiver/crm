-- Mail links (INT-9, PRD 15 I5): a stored link between a mail and a CRM record
-- created from it. Rows belong to one user: a link names a message in that
-- user's mailbox, so nobody else lists or deletes it.

create table mail_links (
    id integer primary key autoincrement,
    user_id integer not null references users(id) on delete cascade,
    account_id text not null,
    message_id text not null,
    thread_id text,
    entity_type text not null check (entity_type in ('task', 'deal', 'note', 'contact')),
    entity_id integer not null,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    unique (user_id, message_id, entity_type, entity_id)
);

create index mail_links_entity_idx on mail_links (entity_type, entity_id);
create index mail_links_message_idx on mail_links (user_id, account_id, message_id);
