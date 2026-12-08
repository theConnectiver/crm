-- Scopes of one token, when narrower than its grant (refresh with a smaller
-- `scope`). Null means the grant's scopes.
alter table oauth_tokens add column scopes text;
