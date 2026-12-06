-- HUB-17: the event index keeps the status of an event (confirmed or tentative)
-- so the contact timeline can draw its appointment card state. The index is a
-- rebuildable cache: the next sync refills the column, existing rows count as
-- confirmed until then.

alter table event_index add column status text not null default 'confirmed'
    check (status in ('confirmed', 'tentative'));
