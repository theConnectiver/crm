-- DATA-2: contacts_summary.last_seen is the latest real activity, not a stored date.
-- View only: no data is changed. Every other column is unchanged.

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
    -- Last activity is computed, never stored: the latest contact note, completed
    -- task, mail link or appointment. NULL when the contact has none.
    (select max(d) from (
        select n.date as d from contact_notes n where n.contact_id = co.id
        union all
        select t.done_date from tasks t where t.contact_id = co.id and t.done_date is not null
        union all
        select m.created_at from mail_links m where m.entity_type = 'contact' and m.entity_id = co.id
        union all
        select a.created_at from appointments a where a.contact_id = co.id
    )) as last_seen,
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
