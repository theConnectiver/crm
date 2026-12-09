-- Automations and outgoing webhooks (CRM-2). A rule belongs to a user, fires on
-- one event with simple conditions, and runs one action: a signed webhook or a
-- task. The signing secret is kept sealed (AES-GCM); it is shown once at creation.
create table automations (
    id integer primary key autoincrement,
    owner_id integer not null references users (id) on delete cascade,
    name text not null,
    trigger text not null
        check (trigger in ('deal.stage_changed', 'contact.created', 'task.created', 'task.due')),
    conditions_json text not null default '[]' check (json_valid(conditions_json)),
    action text not null check (action in ('webhook', 'create_task')),
    webhook_url text,
    secret_sealed text,
    task_text text,
    task_due_days integer,
    enabled integer not null default 1 check (enabled in (0, 1)),
    created_at integer not null
);
create index automations_owner on automations (owner_id);

-- One row per event matched by a rule; the unique key makes a replayed event a no-op.
create table automation_deliveries (
    id integer primary key autoincrement,
    automation_id integer not null references automations (id) on delete cascade,
    event_key text not null,
    payload_json text not null check (json_valid(payload_json)),
    status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
    attempts integer not null default 0,
    next_attempt_at integer not null,
    http_status integer,
    error text,
    created_at integer not null,
    finished_at integer,
    unique (automation_id, event_key)
);
create index automation_deliveries_due on automation_deliveries (status, next_attempt_at);

-- Single row: last audit_log id already turned into events.
create table automation_cursor (
    id integer primary key check (id = 1),
    last_audit_id integer not null
);
insert into automation_cursor (id, last_audit_id)
    values (1, (select coalesce(max(id), 0) from audit_log));
