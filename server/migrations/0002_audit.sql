-- Audit log of every record mutation, and the custom_data column that holds
-- user-defined fields (validated against metadata by S2, passed through by S3).

create table audit_log (
    id integer primary key autoincrement,
    at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    actor text,
    action text not null check (action in ('create', 'update', 'delete')),
    entity text not null,
    record_id integer not null,
    -- Set when the row was removed by a foreign key cascade, e.g. 'cascade:companies:3'.
    cause text,
    before_json text check (before_json is null or json_valid(before_json)),
    after_json text check (after_json is null or json_valid(after_json))
);

create index audit_log_entity_record_idx on audit_log (entity, record_id);

-- Append-only: the trail must survive a bug or a compromised token.
create trigger audit_log_no_update before update on audit_log
begin
    select raise(abort, 'audit_log is append-only');
end;

create trigger audit_log_no_delete before delete on audit_log
begin
    select raise(abort, 'audit_log is append-only');
end;

alter table companies add column custom_data text not null default '{}'
    check (json_valid(custom_data) and json_type(custom_data) = 'object');
alter table contact_refs add column custom_data text not null default '{}'
    check (json_valid(custom_data) and json_type(custom_data) = 'object');
alter table contact_notes add column custom_data text not null default '{}'
    check (json_valid(custom_data) and json_type(custom_data) = 'object');
alter table deals add column custom_data text not null default '{}'
    check (json_valid(custom_data) and json_type(custom_data) = 'object');
alter table deal_notes add column custom_data text not null default '{}'
    check (json_valid(custom_data) and json_type(custom_data) = 'object');
alter table tags add column custom_data text not null default '{}'
    check (json_valid(custom_data) and json_type(custom_data) = 'object');
alter table tasks add column custom_data text not null default '{}'
    check (json_valid(custom_data) and json_type(custom_data) = 'object');
