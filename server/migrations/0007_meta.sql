-- Metadata engine (S2): entities that accept custom fields, the fields
-- themselves, pipelines with their stages, and saved views. The server reads
-- these tables on every request, so a change needs no restart.

create table entity_defs (
    id integer primary key autoincrement,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    name text not null unique,
    label text not null check (length(label) between 1 and 120)
);

create table field_defs (
    id integer primary key autoincrement,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    entity text not null,
    key text not null check (key glob '[a-z]*' and key not glob '*[^a-z0-9_]*' and length(key) <= 64),
    label text not null check (length(label) between 1 and 120),
    type text not null check (type in ('text', 'number', 'date', 'select', 'boolean')),
    required integer not null default 0 check (required in (0, 1)),
    -- JSON array of strings for a select field, NULL for the other types.
    options text check (options is null or (json_valid(options) and json_type(options) = 'array')),
    unique (entity, key)
);

create table pipeline_defs (
    id integer primary key autoincrement,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    key text not null unique check (key glob '[a-z]*' and key not glob '*[^a-z0-9_]*' and length(key) <= 64),
    label text not null check (length(label) between 1 and 120)
);

create table stage_defs (
    id integer primary key autoincrement,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    pipeline_id integer not null references pipeline_defs (id) on delete cascade,
    key text not null check (key glob '[a-z]*' and key not glob '*[^a-z0-9_]*' and length(key) <= 64),
    label text not null check (length(label) between 1 and 120),
    position integer not null default 0 check (position >= 0),
    color text,
    unique (pipeline_id, key)
);

create table view_defs (
    id integer primary key autoincrement,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    entity text not null,
    name text not null check (length(name) between 1 and 120),
    filters text not null default '{}' check (json_valid(filters) and json_type(filters) = 'object'),
    sort text,
    columns text check (columns is null or (json_valid(columns) and json_type(columns) = 'array')),
    unique (entity, name)
);

insert into entity_defs (name, label) values
    ('companies', 'Companies'),
    ('contacts', 'Contacts'),
    ('contact_notes', 'Contact notes'),
    ('deals', 'Deals'),
    ('deal_notes', 'Deal notes'),
    ('tags', 'Tags'),
    ('tasks', 'Tasks');
