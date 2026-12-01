-- Note owner (SV-NoteOwner, PRD 13 E15): contact and deal notes have an author,
-- a CRM user. `sales_id` pointed at the single `sales` row and never carried
-- the author. Ownership is a field, not a right (same model as
-- 0021_task_owner.sql): visibility stays "everyone sees everything".

alter table contact_notes add column owner_id integer references users(id);
alter table deal_notes add column owner_id integer references users(id);

create index contact_notes_owner_id_idx on contact_notes (owner_id);
create index deal_notes_owner_id_idx on deal_notes (owner_id);

-- Backfill: existing notes go to the super-admin. When that row does not exist
-- yet (created at the first login), `ensureSuperAdmin` repeats the backfill.
update contact_notes set owner_id = (select id from users where role = 'super-admin') where owner_id is null;
update deal_notes set owner_id = (select id from users where role = 'super-admin') where owner_id is null;

-- Read side: the author's email, ready to display.
create view contact_notes_summary as
select
    cn.id, cn.contact_id, cn.text, cn.date, cn.sales_id, cn.status,
    cn.attachments, cn.custom_data, cn.owner_id,
    u.email as owner_email
from contact_notes cn
    left join users u on u.id = cn.owner_id;

create view deal_notes_summary as
select
    dn.id, dn.deal_id, dn.type, dn.text, dn.date, dn.sales_id,
    dn.attachments, dn.custom_data, dn.owner_id,
    u.email as owner_email
from deal_notes dn
    left join users u on u.id = dn.owner_id;
