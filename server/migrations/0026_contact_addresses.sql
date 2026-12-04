-- HUB-1: several addresses per contact, and a lookup from any address to its
-- contact. `address_norm` is trimmed, lowercased and IDN-to-ASCII; the first
-- two steps are reproduced here, the IDN step is applied by the server when it
-- next rewrites a contact (mirror sync, write-through or reconcile repair).
-- The table is derived from `contact_refs.email_jsonb` and is not exposed
-- through the records routes or the exports.

create table contact_addresses (
    contact_id integer not null references contact_refs(id) on update cascade on delete cascade,
    address_norm text not null,
    is_primary integer not null default 0 check (is_primary in (0, 1)),
    kind text not null default 'Other',
    primary key (contact_id, address_norm)
) without rowid;

create index contact_addresses_address_norm_idx on contact_addresses (address_norm);

insert into contact_addresses (contact_id, address_norm, is_primary, kind)
select contact_id, norm, case when min(rn) = 1 then 1 else 0 end, coalesce(kind, 'Other')
from (
    select contact_id, norm, kind, row_number() over (partition by contact_id order by key) as rn
    from (
        select c.id as contact_id,
               lower(trim(json_extract(e.value, '$.email'), ' ' || char(9, 10, 13))) as norm,
               json_extract(e.value, '$.type') as kind,
               e.key as key
        from contact_refs c, json_each(coalesce(c.email_jsonb, '[]')) e
    )
    where norm is not null and norm <> ''
)
group by contact_id, norm;
