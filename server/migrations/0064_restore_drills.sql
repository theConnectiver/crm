-- AI-5: nightly restore drill history. Each night the scheduler restores the
-- latest backup into a temporary file, checks it and compares its main table
-- row counts with the live database; the outcome of every run is kept here and
-- shown in the ops status (super-admin). The live database is never modified
-- by the drill itself, only this history row is appended.
create table restore_drills (
    id integer primary key autoincrement,
    ran_at text not null,
    -- Name of the backup file the drill restored, NULL when none was found.
    backup text,
    passed integer not null check (passed in (0, 1)),
    detail text not null
);
