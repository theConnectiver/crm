-- AI-4: quotes, sequences and tags join the global search index (slots 7, 8, 9).
-- Slots 0-6 of the stride-8 rowid space were taken, so the rowid stride grows
-- from 8 to 16: every earlier trigger is dropped and recreated at the new
-- stride, then search_fts is rebuilt from the tables. Generated from
-- server/src/search/ftsDocs.ts (rebuildSearchIndex refills the same rows).

drop trigger if exists companies_fts_ai;
drop trigger if exists companies_fts_au;
drop trigger if exists companies_fts_ad;
drop trigger if exists contact_refs_fts_ai;
drop trigger if exists contact_refs_fts_au;
drop trigger if exists contact_refs_fts_ad;
drop trigger if exists deals_fts_ai;
drop trigger if exists deals_fts_au;
drop trigger if exists deals_fts_ad;
drop trigger if exists tasks_fts_ai;
drop trigger if exists tasks_fts_au;
drop trigger if exists tasks_fts_ad;
drop trigger if exists contact_notes_fts_ai;
drop trigger if exists contact_notes_fts_au;
drop trigger if exists contact_notes_fts_ad;
drop trigger if exists deal_notes_fts_ai;
drop trigger if exists deal_notes_fts_au;
drop trigger if exists deal_notes_fts_ad;
drop trigger if exists custom_records_fts_ai;
drop trigger if exists custom_records_fts_au;
drop trigger if exists custom_records_fts_ad;

create trigger companies_fts_ai after insert on companies begin
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 0, new.name, concat_ws(' ', new.sector, new.description, new.website, new.phone_number, new.zipcode, new.city, new.state_abbr));
end;
create trigger companies_fts_au after update on companies begin
    delete from search_fts where rowid = old.id * 16 + 0;
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 0, new.name, concat_ws(' ', new.sector, new.description, new.website, new.phone_number, new.zipcode, new.city, new.state_abbr));
end;
create trigger companies_fts_ad after delete on companies begin
    delete from search_fts where rowid = old.id * 16 + 0;
end;

create trigger contact_refs_fts_ai after insert on contact_refs begin
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 1, concat_ws(' ', new.first_name, new.last_name), concat_ws(' ', new.title, new.background,
      (select group_concat(case when e.type = 'object' then json_extract(e.value, '$.email') end, ' ') from json_each(case when json_valid(new.email_jsonb) then new.email_jsonb else '[]' end) e),
      (select group_concat(case when p.type = 'object' then json_extract(p.value, '$.number') end, ' ') from json_each(case when json_valid(new.phone_jsonb) then new.phone_jsonb else '[]' end) p)));
end;
create trigger contact_refs_fts_au after update on contact_refs begin
    delete from search_fts where rowid = old.id * 16 + 1;
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 1, concat_ws(' ', new.first_name, new.last_name), concat_ws(' ', new.title, new.background,
      (select group_concat(case when e.type = 'object' then json_extract(e.value, '$.email') end, ' ') from json_each(case when json_valid(new.email_jsonb) then new.email_jsonb else '[]' end) e),
      (select group_concat(case when p.type = 'object' then json_extract(p.value, '$.number') end, ' ') from json_each(case when json_valid(new.phone_jsonb) then new.phone_jsonb else '[]' end) p)));
end;
create trigger contact_refs_fts_ad after delete on contact_refs begin
    delete from search_fts where rowid = old.id * 16 + 1;
end;

create trigger deals_fts_ai after insert on deals begin
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 2, new.name, concat_ws(' ', new.description, (select group_concat(k.value, ' ') from json_each(case when json_valid(new.categories) then new.categories else '[]' end) k)));
end;
create trigger deals_fts_au after update on deals begin
    delete from search_fts where rowid = old.id * 16 + 2;
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 2, new.name, concat_ws(' ', new.description, (select group_concat(k.value, ' ') from json_each(case when json_valid(new.categories) then new.categories else '[]' end) k)));
end;
create trigger deals_fts_ad after delete on deals begin
    delete from search_fts where rowid = old.id * 16 + 2;
end;

create trigger tasks_fts_ai after insert on tasks begin
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 3, '', concat_ws(' ', new.text, new.type));
end;
create trigger tasks_fts_au after update on tasks begin
    delete from search_fts where rowid = old.id * 16 + 3;
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 3, '', concat_ws(' ', new.text, new.type));
end;
create trigger tasks_fts_ad after delete on tasks begin
    delete from search_fts where rowid = old.id * 16 + 3;
end;

create trigger contact_notes_fts_ai after insert on contact_notes begin
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 4, '', concat_ws(' ', new.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(new.attachments) then new.attachments else '[]' end) a)));
end;
create trigger contact_notes_fts_au after update on contact_notes begin
    delete from search_fts where rowid = old.id * 16 + 4;
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 4, '', concat_ws(' ', new.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(new.attachments) then new.attachments else '[]' end) a)));
end;
create trigger contact_notes_fts_ad after delete on contact_notes begin
    delete from search_fts where rowid = old.id * 16 + 4;
end;

create trigger deal_notes_fts_ai after insert on deal_notes begin
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 5, '', concat_ws(' ', new.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(new.attachments) then new.attachments else '[]' end) a)));
end;
create trigger deal_notes_fts_au after update on deal_notes begin
    delete from search_fts where rowid = old.id * 16 + 5;
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 5, '', concat_ws(' ', new.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(new.attachments) then new.attachments else '[]' end) a)));
end;
create trigger deal_notes_fts_ad after delete on deal_notes begin
    delete from search_fts where rowid = old.id * 16 + 5;
end;

create trigger custom_records_fts_ai after insert on custom_records begin
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 6, new.title, (select group_concat(v.value, ' ') from json_each(case when json_valid(new.data) then new.data else '{}' end) v where v.type in ('text', 'integer', 'real')));
end;
create trigger custom_records_fts_au after update on custom_records begin
    delete from search_fts where rowid = old.id * 16 + 6;
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 6, new.title, (select group_concat(v.value, ' ') from json_each(case when json_valid(new.data) then new.data else '{}' end) v where v.type in ('text', 'integer', 'real')));
end;
create trigger custom_records_fts_ad after delete on custom_records begin
    delete from search_fts where rowid = old.id * 16 + 6;
end;

create trigger quotes_fts_ai after insert on quotes begin
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 7, coalesce(new.number, ''), concat_ws(' ', new.status, new.notes));
end;
create trigger quotes_fts_au after update on quotes begin
    delete from search_fts where rowid = old.id * 16 + 7;
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 7, coalesce(new.number, ''), concat_ws(' ', new.status, new.notes));
end;
create trigger quotes_fts_ad after delete on quotes begin
    delete from search_fts where rowid = old.id * 16 + 7;
end;

create trigger sequences_fts_ai after insert on sequences begin
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 8, new.name, '');
end;
create trigger sequences_fts_au after update on sequences begin
    delete from search_fts where rowid = old.id * 16 + 8;
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 8, new.name, '');
end;
create trigger sequences_fts_ad after delete on sequences begin
    delete from search_fts where rowid = old.id * 16 + 8;
end;

create trigger tags_fts_ai after insert on tags begin
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 9, new.name, new.color);
end;
create trigger tags_fts_au after update on tags begin
    delete from search_fts where rowid = old.id * 16 + 9;
    insert into search_fts (rowid, name, content)
    values (new.id * 16 + 9, new.name, new.color);
end;
create trigger tags_fts_ad after delete on tags begin
    delete from search_fts where rowid = old.id * 16 + 9;
end;

delete from search_fts;

insert into search_fts (rowid, name, content)
select r.id * 16 + 0, r.name, concat_ws(' ', r.sector, r.description, r.website, r.phone_number, r.zipcode, r.city, r.state_abbr) from companies r;

insert into search_fts (rowid, name, content)
select r.id * 16 + 1, concat_ws(' ', r.first_name, r.last_name), concat_ws(' ', r.title, r.background,
      (select group_concat(case when e.type = 'object' then json_extract(e.value, '$.email') end, ' ') from json_each(case when json_valid(r.email_jsonb) then r.email_jsonb else '[]' end) e),
      (select group_concat(case when p.type = 'object' then json_extract(p.value, '$.number') end, ' ') from json_each(case when json_valid(r.phone_jsonb) then r.phone_jsonb else '[]' end) p)) from contact_refs r;

insert into search_fts (rowid, name, content)
select r.id * 16 + 2, r.name, concat_ws(' ', r.description, (select group_concat(k.value, ' ') from json_each(case when json_valid(r.categories) then r.categories else '[]' end) k)) from deals r;

insert into search_fts (rowid, name, content)
select r.id * 16 + 3, '', concat_ws(' ', r.text, r.type) from tasks r;

insert into search_fts (rowid, name, content)
select r.id * 16 + 4, '', concat_ws(' ', r.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(r.attachments) then r.attachments else '[]' end) a)) from contact_notes r;

insert into search_fts (rowid, name, content)
select r.id * 16 + 5, '', concat_ws(' ', r.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(r.attachments) then r.attachments else '[]' end) a)) from deal_notes r;

insert into search_fts (rowid, name, content)
select r.id * 16 + 6, r.title, (select group_concat(v.value, ' ') from json_each(case when json_valid(r.data) then r.data else '{}' end) v where v.type in ('text', 'integer', 'real')) from custom_records r;

insert into search_fts (rowid, name, content)
select r.id * 16 + 7, coalesce(r.number, ''), concat_ws(' ', r.status, r.notes) from quotes r;

insert into search_fts (rowid, name, content)
select r.id * 16 + 8, r.name, '' from sequences r;

insert into search_fts (rowid, name, content)
select r.id * 16 + 9, r.name, r.color from tags r;
