-- Appointments (CA4, ADR-013): the CRM keeps only a link to the event written in
-- the organizer's Stalwart calendar, not a copy of it.
-- `resource_href` is the path of the .ics resource on the internal DAV endpoint.
-- A link with no contact and no deal is an appointment made from the Calendar module.

create table appointments (
    uid text primary key,
    organizer_account_id text not null references users(stalwart_account_id) on delete cascade,
    contact_id integer references contact_refs(id) on delete set null,
    deal_id integer references deals(id) on delete set null,
    resource_href text not null,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

create index appointments_organizer_idx on appointments (organizer_account_id);
create index appointments_contact_id_idx on appointments (contact_id);
create index appointments_deal_id_idx on appointments (deal_id);
