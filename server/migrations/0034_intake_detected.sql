-- HUB-17b: what the hub card of a detected appointment needs, and what the undo
-- needs to tell an untouched event from one the user edited.
-- start_at: epoch ms of the appointment found in the mail text (suggested and
-- automatically inserted rows). snapshot: fingerprint of the event the server
-- created (automatic insertions only). Rows written before this migration have
-- both null: they show no card and the undo checks the status only.

alter table intake_log add column start_at integer;
alter table intake_log add column snapshot text;
