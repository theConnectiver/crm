-- CAL-5: per-user notification center. One row per notification sent through
-- the push sender (held approvals, reminders, new mail). It stores what the
-- push already shows: a title, a short body and a link. For mail that is the
-- sender and the subject, never a message body (D-H6).
create table notifications (
  id integer primary key autoincrement,
  user_id integer not null references users(id) on delete cascade,
  kind text not null check (kind in ('approval', 'reminder', 'mail', 'other')),
  title text not null,
  body text not null,
  url text not null,
  created_at integer not null,
  read_at integer
);
create index notifications_user_idx on notifications (user_id, id desc);
