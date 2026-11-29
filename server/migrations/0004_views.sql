-- Summary views and activity log, ported from supabase/schemas/03_views.sql.
-- Differences from upstream: `contacts` is `contact_refs`; json(...) keeps JSON
-- columns as JSON inside json_object; no security_invoker (single owner, no RLS).
-- Global search (08_search.sql) is not a view: it is a LIKE query in the server,
-- FTS5 is deferred.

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
    (select count(*) from deals d where d.company_id = c.id) as nb_deals,
    (select count(*) from contact_refs co where co.company_id = c.id) as nb_contacts
from companies c;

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
    (select count(*) from tasks t where t.contact_id = co.id and t.done_date is null) as nb_tasks
from contact_refs co
    left join companies c on c.id = co.company_id;

create view activity_log as
select
    'company.' || c.id || '.created' as id,
    'company.created' as type,
    c.created_at as date,
    c.id as company_id,
    c.sales_id,
    json_object(
        'id', c.id, 'created_at', c.created_at, 'name', c.name, 'sector', c.sector,
        'size', c.size, 'linkedin_url', c.linkedin_url, 'website', c.website,
        'phone_number', c.phone_number, 'address', c.address, 'zipcode', c.zipcode,
        'city', c.city, 'state_abbr', c.state_abbr, 'sales_id', c.sales_id,
        'context_links', json(c.context_links), 'country', c.country,
        'description', c.description, 'revenue', c.revenue,
        'tax_identifier', c.tax_identifier, 'logo', json(c.logo),
        'custom_data', json(c.custom_data)
    ) as company,
    null as contact,
    null as deal,
    null as contact_note,
    null as deal_note
from companies c
union all
select
    'contact.' || co.id || '.created',
    'contact.created',
    co.first_seen,
    co.company_id,
    co.sales_id,
    null,
    json_object(
        'id', co.id, 'stalwart_id', co.stalwart_id, 'state', co.state,
        'first_name', co.first_name, 'last_name', co.last_name, 'gender', co.gender,
        'title', co.title, 'background', co.background, 'avatar', json(co.avatar),
        'first_seen', co.first_seen, 'last_seen', co.last_seen,
        'has_newsletter', co.has_newsletter, 'status', co.status,
        'tags', json(co.tags), 'company_id', co.company_id, 'sales_id', co.sales_id,
        'linkedin_url', co.linkedin_url, 'email_jsonb', json(co.email_jsonb),
        'phone_jsonb', json(co.phone_jsonb), 'synced_at', co.synced_at,
        'custom_data', json(co.custom_data)
    ),
    null,
    null,
    null
from contact_refs co
union all
select
    'contactNote.' || cn.id || '.created',
    'contactNote.created',
    cn.date,
    co.company_id,
    cn.sales_id,
    null,
    null,
    null,
    json_object(
        'id', cn.id, 'contact_id', cn.contact_id, 'text', cn.text, 'date', cn.date,
        'sales_id', cn.sales_id, 'status', cn.status,
        'attachments', json(cn.attachments), 'custom_data', json(cn.custom_data)
    ),
    null
from contact_notes cn
    left join contact_refs co on co.id = cn.contact_id
union all
select
    'deal.' || d.id || '.created',
    'deal.created',
    d.created_at,
    d.company_id,
    d.sales_id,
    null,
    null,
    json_object(
        'id', d.id, 'name', d.name, 'company_id', d.company_id,
        'contact_ids', json(d.contact_ids), 'categories', json(d.categories),
        'stage', d.stage, 'description', d.description, 'amount', d.amount,
        'created_at', d.created_at, 'updated_at', d.updated_at,
        'archived_at', d.archived_at, 'expected_closing_date', d.expected_closing_date,
        'sales_id', d.sales_id, 'index', d."index", 'custom_data', json(d.custom_data)
    ),
    null,
    null
from deals d
union all
select
    'dealNote.' || dn.id || '.created',
    'dealNote.created',
    dn.date,
    d.company_id,
    dn.sales_id,
    null,
    null,
    null,
    null,
    json_object(
        'id', dn.id, 'deal_id', dn.deal_id, 'type', dn.type, 'text', dn.text,
        'date', dn.date, 'sales_id', dn.sales_id,
        'attachments', json(dn.attachments), 'custom_data', json(dn.custom_data)
    )
from deal_notes dn
    left join deals d on d.id = dn.deal_id;
