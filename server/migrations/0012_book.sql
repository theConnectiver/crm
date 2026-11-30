-- Shared address book (C4, ADR-012). The CRM contacts live in one Stalwart
-- address book shared with the user accounts; `contact_refs` stays a cache of
-- it and remembers which book each card is in.

-- Stalwart address book id of the card. NULL: the card is still in the
-- account's own book (before the migration).
alter table contact_refs add column address_book_id text;

-- The shared book, one row. `migrated_at` is set when the cards were copied and
-- the mirror rewired; only then do the sync and the write-through use the book.
create table shared_book (
    id integer primary key check (id = 1),
    address_book_id text not null,
    -- Stalwart account that owns the book (the service account).
    account_id text not null,
    name text not null,
    created_at text not null,
    migrated_at text
);
