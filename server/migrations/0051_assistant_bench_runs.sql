-- Assistant bench history (AI-7): one row per recorded bench run, so the weekly
-- review can compare the latest run with the previous one. Scores only, no mail.
create table assistant_bench_runs (
    id integer primary key autoincrement,
    recorded_at integer not null,
    ok integer not null check (ok in (0, 1)),
    classes_json text not null
);
create index assistant_bench_runs_recorded on assistant_bench_runs (recorded_at);
