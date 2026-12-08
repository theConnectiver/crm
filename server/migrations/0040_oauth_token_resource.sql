-- Audience (RFC 8707 resource) of one token, when narrower than its grant
-- (refresh with a narrower `resource`). Null means the grant's resource.
alter table oauth_tokens add column resource text;
