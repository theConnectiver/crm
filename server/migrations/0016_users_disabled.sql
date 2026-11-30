-- Account disabling (AD3): a disabled user can no longer sign in and loses
-- every session. The row stays, so ownership of records is kept.
alter table users add column disabled_at integer;
