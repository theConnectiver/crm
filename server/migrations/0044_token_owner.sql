-- SAFE-2: a crm_ key records the user whose session minted it, so the kill
-- switch can revoke every key of one user; deleting the account deletes its keys. Keys made before this stay unowned.
alter table api_tokens add column user_id integer references users(id) on delete cascade;
create index api_tokens_user_idx on api_tokens (user_id);

-- Attribute keys made through the AI access screen before this column existed:
-- their create audit row names the session of the creator.
update api_tokens set user_id = (
  select u.id from audit_log a join users u on 'session:' || u.email = a.actor
   where a.entity = 'api_tokens' and a.action = 'create' and a.record_id = api_tokens.id
   limit 1)
 where user_id is null;
