-- Company notes (AI-2): a note on a company, same model as contact_notes and
-- deal_notes (free text, date, author). The generic records routes, the OAuth
-- scope table and the MCP tools serve it like the other note entities.

create table company_notes (
    id integer primary key autoincrement,
    company_id integer not null references companies(id) on update cascade on delete cascade,
    text text,
    date text default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    sales_id integer references sales(id) on update cascade on delete cascade,
    owner_id integer references users(id),
    custom_data text not null default '{}'
        check (json_valid(custom_data) and json_type(custom_data) = 'object')
);
create index company_notes_company on company_notes (company_id);
create index company_notes_owner_id_idx on company_notes (owner_id);
