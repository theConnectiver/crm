-- Connection settings of the local assistant (AI-1): one row. The key is kept
-- sealed (AES-256-GCM, key derived from the server secret) and never returned.
create table assistant_config (
    id integer primary key check (id = 1),
    endpoint_url text,
    key_sealed text,
    -- JSON array of scopes from the fixed list in settings/assistant.ts.
    allowed_scopes text not null default '[]',
    enabled integer not null default 0 check (enabled in (0, 1)),
    updated_at integer not null default 0
);

insert into assistant_config (id) values (1);
