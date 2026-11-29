-- Deleting a company must never delete contact_refs: contacts are owned by
-- Stalwart. Recreate contact_refs with ON DELETE SET NULL on company_id.
-- The runner turns foreign keys off around this file (so dropping the old table
-- does not cascade into notes and tasks) and checks foreign keys afterwards.

create table contact_refs_new (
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
    company_id integer references companies(id) on update cascade on delete set null,
    sales_id integer references sales(id),
    linkedin_url text,
    email_jsonb text check (email_jsonb is null or json_valid(email_jsonb)),
    phone_jsonb text check (phone_jsonb is null or json_valid(phone_jsonb)),
    synced_at text,
    custom_data text not null default '{}'
        check (json_valid(custom_data) and json_type(custom_data) = 'object')
);

insert into contact_refs_new (
    id, stalwart_id, state, first_name, last_name, gender, title, background,
    avatar, first_seen, last_seen, has_newsletter, status, tags, company_id,
    sales_id, linkedin_url, email_jsonb, phone_jsonb, synced_at, custom_data
) select
    id, stalwart_id, state, first_name, last_name, gender, title, background,
    avatar, first_seen, last_seen, has_newsletter, status, tags, company_id,
    sales_id, linkedin_url, email_jsonb, phone_jsonb, synced_at, custom_data
from contact_refs;

drop table contact_refs;
alter table contact_refs_new rename to contact_refs;
create index contact_refs_company_id_idx on contact_refs (company_id);
