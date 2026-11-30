-- Rights per domain for an API key (SV-AIAccess). NULL means every domain, as
-- before; otherwise a JSON array of domain names the key may reach.
alter table api_tokens add column domains text
    check (domains is null or (json_valid(domains) and json_type(domains) = 'array'));
