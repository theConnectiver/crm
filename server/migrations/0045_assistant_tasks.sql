-- Assistant tasks (AI-4): the owner queues a task, the assistant runs it
-- through the bounded loop. The trace is kept with the task; held actions
-- point back to it.
create table assistant_tasks (
    id integer primary key autoincrement,
    user_id integer not null references users (id) on delete cascade,
    task text not null,
    status text not null default 'queued'
        check (status in ('queued', 'running', 'done', 'failed')),
    created_at integer not null,
    started_at integer,
    finished_at integer,
    answer text,
    error text,
    trace_json text
);
create index assistant_tasks_user on assistant_tasks (user_id, status);

alter table pending_actions add column assistant_task_id integer
    references assistant_tasks (id) on delete set null;
create index pending_actions_assistant_task on pending_actions (assistant_task_id)
    where assistant_task_id is not null;
