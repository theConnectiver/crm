-- SAFE-2: a crm_ key records the user whose session minted it, so the kill
-- switch can revoke every key of one user. Keys made before this stay unowned.
alter table api_tokens add column user_id integer references users(id);
create index api_tokens_user_idx on api_tokens (user_id);
