-- FND-1: SQLite FTS5 global search, accent-insensitive (unicode61
-- remove_diacritics 2) with prefix matching. `search_fts` is a rebuildable
-- cache of companies, contacts, deals, tasks and notes: triggers keep it in
-- sync on every write path, rebuildSearchIndex() refills it from the tables.
-- Generated from server/src/search/ftsDocs.ts (a test checks they agree).

create virtual table search_fts using fts5(
    name, content,
    tokenize = 'unicode61 remove_diacritics 2',
    prefix = '2 3 4'
);

create trigger companies_fts_ai after insert on companies begin
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 0, new.name, concat_ws(' ', new.sector, new.description, new.website, new.phone_number, new.zipcode, new.city, new.state_abbr));
end;
create trigger companies_fts_au after update on companies begin
    delete from search_fts where rowid = old.id * 8 + 0;
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 0, new.name, concat_ws(' ', new.sector, new.description, new.website, new.phone_number, new.zipcode, new.city, new.state_abbr));
end;
create trigger companies_fts_ad after delete on companies begin
    delete from search_fts where rowid = old.id * 8 + 0;
end;

create trigger contact_refs_fts_ai after insert on contact_refs begin
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 1, concat_ws(' ', new.first_name, new.last_name), concat_ws(' ', new.title, new.background,
      (select group_concat(case when e.type = 'object' then json_extract(e.value, '$.email') end, ' ') from json_each(case when json_valid(new.email_jsonb) then new.email_jsonb else '[]' end) e),
      (select group_concat(case when p.type = 'object' then json_extract(p.value, '$.number') end, ' ') from json_each(case when json_valid(new.phone_jsonb) then new.phone_jsonb else '[]' end) p)));
end;
create trigger contact_refs_fts_au after update on contact_refs begin
    delete from search_fts where rowid = old.id * 8 + 1;
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 1, concat_ws(' ', new.first_name, new.last_name), concat_ws(' ', new.title, new.background,
      (select group_concat(case when e.type = 'object' then json_extract(e.value, '$.email') end, ' ') from json_each(case when json_valid(new.email_jsonb) then new.email_jsonb else '[]' end) e),
      (select group_concat(case when p.type = 'object' then json_extract(p.value, '$.number') end, ' ') from json_each(case when json_valid(new.phone_jsonb) then new.phone_jsonb else '[]' end) p)));
end;
create trigger contact_refs_fts_ad after delete on contact_refs begin
    delete from search_fts where rowid = old.id * 8 + 1;
end;

create trigger deals_fts_ai after insert on deals begin
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 2, new.name, concat_ws(' ', new.description, (select group_concat(k.value, ' ') from json_each(case when json_valid(new.categories) then new.categories else '[]' end) k)));
end;
create trigger deals_fts_au after update on deals begin
    delete from search_fts where rowid = old.id * 8 + 2;
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 2, new.name, concat_ws(' ', new.description, (select group_concat(k.value, ' ') from json_each(case when json_valid(new.categories) then new.categories else '[]' end) k)));
end;
create trigger deals_fts_ad after delete on deals begin
    delete from search_fts where rowid = old.id * 8 + 2;
end;

create trigger tasks_fts_ai after insert on tasks begin
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 3, '', concat_ws(' ', new.text, new.type));
end;
create trigger tasks_fts_au after update on tasks begin
    delete from search_fts where rowid = old.id * 8 + 3;
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 3, '', concat_ws(' ', new.text, new.type));
end;
create trigger tasks_fts_ad after delete on tasks begin
    delete from search_fts where rowid = old.id * 8 + 3;
end;

create trigger contact_notes_fts_ai after insert on contact_notes begin
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 4, '', concat_ws(' ', new.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(new.attachments) then new.attachments else '[]' end) a)));
end;
create trigger contact_notes_fts_au after update on contact_notes begin
    delete from search_fts where rowid = old.id * 8 + 4;
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 4, '', concat_ws(' ', new.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(new.attachments) then new.attachments else '[]' end) a)));
end;
create trigger contact_notes_fts_ad after delete on contact_notes begin
    delete from search_fts where rowid = old.id * 8 + 4;
end;

create trigger deal_notes_fts_ai after insert on deal_notes begin
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 5, '', concat_ws(' ', new.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(new.attachments) then new.attachments else '[]' end) a)));
end;
create trigger deal_notes_fts_au after update on deal_notes begin
    delete from search_fts where rowid = old.id * 8 + 5;
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 5, '', concat_ws(' ', new.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(new.attachments) then new.attachments else '[]' end) a)));
end;
create trigger deal_notes_fts_ad after delete on deal_notes begin
    delete from search_fts where rowid = old.id * 8 + 5;
end;

insert into search_fts (rowid, name, content)
select r.id * 8 + 0, r.name, concat_ws(' ', r.sector, r.description, r.website, r.phone_number, r.zipcode, r.city, r.state_abbr) from companies r;

insert into search_fts (rowid, name, content)
select r.id * 8 + 1, concat_ws(' ', r.first_name, r.last_name), concat_ws(' ', r.title, r.background,
      (select group_concat(case when e.type = 'object' then json_extract(e.value, '$.email') end, ' ') from json_each(case when json_valid(r.email_jsonb) then r.email_jsonb else '[]' end) e),
      (select group_concat(case when p.type = 'object' then json_extract(p.value, '$.number') end, ' ') from json_each(case when json_valid(r.phone_jsonb) then r.phone_jsonb else '[]' end) p)) from contact_refs r;

insert into search_fts (rowid, name, content)
select r.id * 8 + 2, r.name, concat_ws(' ', r.description, (select group_concat(k.value, ' ') from json_each(case when json_valid(r.categories) then r.categories else '[]' end) k)) from deals r;

insert into search_fts (rowid, name, content)
select r.id * 8 + 3, '', concat_ws(' ', r.text, r.type) from tasks r;

insert into search_fts (rowid, name, content)
select r.id * 8 + 4, '', concat_ws(' ', r.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(r.attachments) then r.attachments else '[]' end) a)) from contact_notes r;

insert into search_fts (rowid, name, content)
select r.id * 8 + 5, '', concat_ws(' ', r.text, (select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(case when json_valid(r.attachments) then r.attachments else '[]' end) a)) from deal_notes r;
