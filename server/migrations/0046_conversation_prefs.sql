-- CAL-4: per-user snooze and pin of a conversation of the mail hub. `conv_key`
-- is the conversation key of the list (`c-<contact id>` or `a-<address>`); it
-- names no mail content. A snooze is a timestamp, so a conversation returns by
-- itself when the time passes, with no job to run or lose on restart.
create table conversation_prefs (
  user_id integer not null references users(id) on delete cascade,
  conv_key text not null check (length(conv_key) between 3 and 500),
  pinned_at integer,
  snoozed_until integer,
  updated_at integer not null,
  primary key (user_id, conv_key)
) without rowid;
