-- Approval queue for sensitive API actions (an AI assistant calls the API with
-- a Bearer key; some actions wait for a human) and the idempotency store of
-- Bearer writes. Timestamps are epoch milliseconds.

create table pending_actions (
    id integer primary key autoincrement,
    created_at integer not null,
    -- Who asked: 'token:<id>' (or a future OAuth client name).
    requester text not null,
    -- Principal to replay the request as, JSON ({kind, id, scope, domains}).
    principal_json text not null,
    -- CRM user who owns the action and may decide it, when known.
    user_id integer,
    method text not null,
    url text not null,
    body_json text,
    summary text not null,
    preview_json text,
    status text not null default 'pending'
        check (status in ('pending', 'approved', 'rejected', 'expired', 'executed', 'failed')),
    decided_by text,
    decided_at integer,
    result_status integer,
    result_body text,
    expires_at integer not null
);

create index pending_actions_status_idx on pending_actions (status, created_at);
create index pending_actions_requester_idx on pending_actions (requester, status);

create table idempotency_keys (
    requester text not null,
    idem_key text not null,
    request_hash text not null,
    created_at integer not null,
    -- Null while the first request is still running.
    response_status integer,
    response_type text,
    response_body text,
    primary key (requester, idem_key)
);

create index idempotency_keys_created_idx on idempotency_keys (created_at);
