-- Ownership (P1, PRD 12.2 D4): every contact, company and deal has an owner (a
-- CRM user) and may belong to an organization. Ownership is a field, not a
-- right: visibility stays "everyone sees everything".
-- The pre-existing `sales_id` columns are left untouched.

create table organizations (
    id integer primary key autoincrement,
    name text not null,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

alter table contact_refs add column owner_id integer references users(id);
alter table contact_refs add column organization_id integer references organizations(id) on delete set null;
alter table companies add column owner_id integer references users(id);
alter table companies add column organization_id integer references organizations(id) on delete set null;
alter table deals add column owner_id integer references users(id);
alter table deals add column organization_id integer references organizations(id) on delete set null;

create index contact_refs_owner_id_idx on contact_refs (owner_id);
create index contact_refs_organization_id_idx on contact_refs (organization_id);
create index companies_owner_id_idx on companies (owner_id);
create index companies_organization_id_idx on companies (organization_id);
create index deals_owner_id_idx on deals (owner_id);
create index deals_organization_id_idx on deals (organization_id);

-- Backfill: every existing row goes to the super-admin. When that row does not
-- exist yet (it is created at the first login), the updates below touch nothing
-- and `ensureSuperAdmin` repeats the same backfill, idempotently, at login.
update contact_refs set owner_id = (select id from users where role = 'super-admin') where owner_id is null;
update companies set owner_id = (select id from users where role = 'super-admin') where owner_id is null;
update deals set owner_id = (select id from users where role = 'super-admin') where owner_id is null;

-- A card that arrives from Stalwart has no CRM user behind it: the super-admin owns it.
create trigger contact_refs_default_owner after insert on contact_refs
when new.owner_id is null
begin
    update contact_refs
    set owner_id = (select id from users where role = 'super-admin')
    where id = new.id;
end;

drop view companies_summary;
create view companies_summary as
select
    c.id,
    c.created_at,
    c.name,
    c.sector,
    c.size,
    c.linkedin_url,
    c.website,
    c.phone_number,
    c.address,
    c.zipcode,
    c.city,
    c.state_abbr,
    c.sales_id,
    c.context_links,
    c.country,
    c.description,
    c.revenue,
    c.tax_identifier,
    c.logo,
    c.owner_id,
    c.organization_id,
    u.email as owner_email,
    o.name as organization_name,
    (select count(*) from deals d where d.company_id = c.id) as nb_deals,
    (select count(*) from contact_refs co where co.company_id = c.id) as nb_contacts
from companies c
    left join users u on u.id = c.owner_id
    left join organizations o on o.id = c.organization_id;

drop view contacts_summary;
create view contacts_summary as
select
    co.id,
    co.first_name,
    co.last_name,
    co.gender,
    co.title,
    co.background,
    co.avatar,
    co.first_seen,
    co.last_seen,
    co.has_newsletter,
    co.status,
    co.tags,
    co.company_id,
    co.sales_id,
    co.linkedin_url,
    co.email_jsonb,
    co.phone_jsonb,
    (select json_group_array(json_extract(e.value, '$.email')) from json_each(co.email_jsonb) e) as email_fts,
    (select json_group_array(json_extract(p.value, '$.number')) from json_each(co.phone_jsonb) p) as phone_fts,
    c.name as company_name,
    (select count(*) from tasks t where t.contact_id = co.id and t.done_date is null) as nb_tasks,
    co.owner_id,
    co.organization_id,
    u.email as owner_email,
    o.name as organization_name,
    -- A contact with no organization is shown, flagged as a draft, never blocked.
    case when co.organization_id is null then 1 else 0 end as is_draft
from contact_refs co
    left join companies c on c.id = co.company_id
    left join users u on u.id = co.owner_id
    left join organizations o on o.id = co.organization_id;

-- The owner picker lists users without exposing the Stalwart account id.
create view crm_users as select id, email, role from users;
