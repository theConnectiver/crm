-- Web Vitals (SPEED-1): p75 of INP, LCP and CLS per screen, measured in the
-- browser. One row per sample; the screen is a route pattern such as
-- /contacts/:id, never a full URL. Reports older than 30 days are purged when
-- a batch is stored (server/src/vitals/routes.ts).

create table web_vitals (
    id integer primary key autoincrement,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    screen text not null check (
        length(screen) between 1 and 200
        and substr(screen, 1, 1) = '/'
        and substr(screen, 2, 1) <> '/'
        and screen not like '%?%'
        and screen not like '%#%'
    ),
    metric text not null check (metric in ('INP', 'LCP', 'CLS')),
    value real not null check (value >= 0)
);

create index web_vitals_screen_created_idx on web_vitals (screen, created_at);
create index web_vitals_created_idx on web_vitals (created_at);
