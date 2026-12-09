-- Quotes with lines, totals and PDF (CRM-5). Amounts are integer cents; rates and
-- discounts are percentages. A quote belongs to one deal.
create table products (
    id integer primary key autoincrement,
    name text not null,
    unit_price_cents integer not null check (unit_price_cents >= 0),
    vat_rate real not null default 20 check (vat_rate >= 0 and vat_rate <= 100),
    created_at integer not null
);

create table quotes (
    id integer primary key autoincrement,
    deal_id integer not null references deals (id) on delete cascade,
    number text unique,
    status text not null default 'draft'
        check (status in ('draft', 'sent', 'accepted', 'refused')),
    issued_on text not null,
    valid_until text,
    notes text,
    created_at integer not null
);
create index quotes_deal on quotes (deal_id);

create table quote_lines (
    id integer primary key autoincrement,
    quote_id integer not null references quotes (id) on delete cascade,
    position integer not null,
    product_id integer references products (id) on delete set null,
    label text not null,
    quantity real not null check (quantity > 0),
    unit_price_cents integer not null check (unit_price_cents >= 0),
    vat_rate real not null check (vat_rate >= 0 and vat_rate <= 100),
    discount_percent real not null default 0 check (discount_percent >= 0 and discount_percent <= 100)
);
create index quote_lines_quote on quote_lines (quote_id, position);
