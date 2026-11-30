-- Last startup canary against Stalwart (R1). One row: when it was sent and the
-- last known result, so a service restarting in a loop does not spend the
-- failure budget on a canary at every start.

create table stalwart_login_canary (
    id integer primary key check (id = 1),
    at integer not null,
    result text not null check (result in ('passed', 'rejected', 'unknown'))
);
