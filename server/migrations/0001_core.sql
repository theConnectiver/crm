-- Core schema, ported from supabase/schemas/01_tables.sql.
-- Differences from upstream: no auth or RLS tables, no Supabase extensions.
-- Types: bigint identity -> integer primary key; timestamps -> ISO-8601 text;
-- booleans -> 0/1; json, jsonb and arrays -> JSON text; citext -> text nocase.
-- `contacts` becomes `contact_refs`, the mirror of Stalwart ContactCards.
-- `sales` holds the single owner row.

create table sales (
    id integer primary key check (id = 1),
    first_name text not null default 'Pending',
    last_name text not null default 'Pending',
    email text collate nocase not null,
    avatar text check (avatar is null or json_valid(avatar)),
    secondary_emails text not null default '[]'
        check (json_valid(secondary_emails) and json_type(secondary_emails) = 'array')
);

create table companies (
    id integer primary key autoincrement,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    name text not null,
    sector text,
    size integer,
    linkedin_url text,
    website text collate nocase,
    phone_number text,
    address text,
    zipcode text,
    city text,
    state_abbr text,
    sales_id integer references sales(id),
    context_links text check (context_links is null or json_valid(context_links)),
    country text,
    description text,
    revenue text,
    tax_identifier text,
    logo text check (logo is null or json_valid(logo))
);

create table contact_refs (
    id integer primary key autoincrement,
    stalwart_id text not null unique,
    state text,
    first_name text,
    last_name text,
    gender text,
    title text,
    background text,
    avatar text check (avatar is null or json_valid(avatar)),
    first_seen text,
    last_seen text,
    has_newsletter integer check (has_newsletter is null or has_newsletter in (0, 1)),
    status text,
    tags text check (tags is null or json_valid(tags)),
    company_id integer references companies(id) on update cascade on delete cascade,
    sales_id integer references sales(id),
    linkedin_url text,
    email_jsonb text check (email_jsonb is null or json_valid(email_jsonb)),
    phone_jsonb text check (phone_jsonb is null or json_valid(phone_jsonb)),
    synced_at text
);

create table contact_notes (
    id integer primary key autoincrement,
    contact_id integer not null references contact_refs(id) on update cascade on delete cascade,
    text text,
    date text default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    sales_id integer references sales(id) on update cascade on delete cascade,
    status text,
    attachments text check (attachments is null or json_valid(attachments))
);

create table deals (
    id integer primary key autoincrement,
    name text not null,
    company_id integer references companies(id) on update cascade on delete cascade,
    contact_ids text check (contact_ids is null or json_valid(contact_ids)),
    categories text check (categories is null or json_valid(categories)),
    stage text not null,
    description text,
    amount integer,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    archived_at text,
    expected_closing_date text,
    sales_id integer references sales(id),
    "index" integer,
    -- Rejects implausible dates such as typos with 5-digit years.
    constraint deals_expected_closing_date_range
        check (expected_closing_date is null
               or expected_closing_date between '1900-01-01' and '2900-12-31')
);

create table deal_notes (
    id integer primary key autoincrement,
    deal_id integer not null references deals(id) on update cascade on delete cascade,
    type text,
    text text,
    date text default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    sales_id integer references sales(id),
    attachments text check (attachments is null or json_valid(attachments))
);

create table tags (
    id integer primary key autoincrement,
    name text not null,
    color text not null
);

create table tasks (
    id integer primary key autoincrement,
    contact_id integer not null references contact_refs(id) on update cascade on delete cascade,
    type text,
    text text,
    due_date text,
    done_date text,
    sales_id integer references sales(id),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

create index contact_notes_contact_id_idx on contact_notes (contact_id);
create index contact_refs_company_id_idx on contact_refs (company_id);
create index deal_notes_deal_id_idx on deal_notes (deal_id);
create index deals_company_id_idx on deals (company_id);
create index tasks_contact_id_idx on tasks (contact_id);
