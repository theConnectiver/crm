-- FND-6: the built-in assistant is recognised by a flag only server code sets
-- (dynamic client registration cannot), never by its redirect URI.
alter table oauth_clients add column is_assistant integer not null default 0;
