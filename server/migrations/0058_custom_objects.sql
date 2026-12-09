-- Custom objects (CRM-8): the super-admin defines an object (key, French label,
-- typed fields) and every user fills records of it. The field list is a JSON
-- array on the definition; a record keeps its values in one JSON object. A
-- record is found by global search through slot 6 of search_fts.

create table custom_objects (
    id integer primary key autoincrement,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    key text not null unique check (key glob '[a-z]*' and key not glob '*[^a-z0-9_]*' and length(key) <= 40),
    label text not null check (length(label) between 1 and 120),
    label_plural text not null check (length(label_plural) between 1 and 120),
    -- JSON array of { key, label, type, required, options, target }.
    fields text not null default '[]' check (json_valid(fields) and json_type(fields) = 'array')
);

create table custom_records (
    id integer primary key autoincrement,
    object_id integer not null references custom_objects(id) on delete cascade,
    owner_id integer references users(id),
    -- Display name: the value of the object's first text field.
    title text not null default '',
    data text not null default '{}' check (json_valid(data) and json_type(data) = 'object'),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
create index custom_records_object_id_idx on custom_records (object_id);
create index custom_records_owner_id_idx on custom_records (owner_id);

-- Search index, slot 6 (generated from server/src/search/ftsDocs.ts).
create trigger custom_records_fts_ai after insert on custom_records begin
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 6, new.title, (select group_concat(v.value, ' ') from json_each(case when json_valid(new.data) then new.data else '{}' end) v where v.type in ('text', 'integer', 'real')));
end;
create trigger custom_records_fts_au after update on custom_records begin
    delete from search_fts where rowid = old.id * 8 + 6;
    insert into search_fts (rowid, name, content)
    values (new.id * 8 + 6, new.title, (select group_concat(v.value, ' ') from json_each(case when json_valid(new.data) then new.data else '{}' end) v where v.type in ('text', 'integer', 'real')));
end;
create trigger custom_records_fts_ad after delete on custom_records begin
    delete from search_fts where rowid = old.id * 8 + 6;
end;

-- Links from a record field of type "link" to a contact, a company or a deal.
-- The target is polymorphic, so triggers (not a foreign key) drop the links of
-- a deleted target.
create table custom_record_links (
    record_id integer not null references custom_records(id) on delete cascade,
    field_key text not null,
    target_type text not null check (target_type in ('contact', 'company', 'deal')),
    target_id integer not null,
    primary key (record_id, field_key)
);
create index custom_record_links_target_idx on custom_record_links (target_type, target_id);

create trigger contact_refs_custom_links_ad after delete on contact_refs begin
    delete from custom_record_links where target_type = 'contact' and target_id = old.id;
end;
create trigger companies_custom_links_ad after delete on companies begin
    delete from custom_record_links where target_type = 'company' and target_id = old.id;
end;
create trigger deals_custom_links_ad after delete on deals begin
    delete from custom_record_links where target_type = 'deal' and target_id = old.id;
end;
