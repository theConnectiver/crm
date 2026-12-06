-- HUB-7: unread flag of an indexed message, so the conversation list can show
-- an unread count. Metadata only (a flag, no content). Existing rows are read
-- (0) until the feed worker rewrites them with the mailbox's $seen state.

alter table mail_index add column unread integer not null default 0 check (unread in (0, 1));
