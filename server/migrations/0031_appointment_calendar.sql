-- Appointments (INT-18): the calendar the organizer chose when creating the event.
-- Null means the default calendar (rows created before this column, or no choice made).

alter table appointments add column calendar_id text;
