-- Attachments on local disk (S5): one row per stored file. The file lives in
-- ATTACHMENTS_DIR under `file_id`, a random identifier that is the only thing
-- ever used to build a path. `name` is the sanitized original name, kept as
-- metadata for the download header and never used on disk.

create table attachments (
    id integer primary key autoincrement,
    file_id text not null unique check (length(file_id) = 32 and file_id not glob '*[^0-9a-f]*'),
    name text not null,
    mime text not null,
    size integer not null check (size >= 0),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    created_by text
);
