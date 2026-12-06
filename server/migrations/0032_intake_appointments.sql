-- HUB-12 (D-H5): the per-user switch for automatic appointment insertion.
-- No row, or no value, means on. The suggestions and dismissals of detected
-- appointments live in intake_log (0025, kind 'suggestion'); no new table.
alter table intake_prefs add column auto_appointments integer not null default 1 check (auto_appointments in (0, 1));
