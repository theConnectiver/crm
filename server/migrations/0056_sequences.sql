-- Follow-up sequences (CRM-6). A sequence is an ordered list of steps, each a
-- day offset and a task text. Enrolling a contact (or the contact of a deal)
-- makes the scheduler create one task per step when its offset is reached.
-- Nothing is sent: a mail step only creates a task carrying a draft.
create table sequences (
    id integer primary key autoincrement,
    owner_id integer not null references users (id) on delete cascade,
    name text not null,
    created_at integer not null
);
create index sequences_owner on sequences (owner_id);

create table sequence_steps (
    id integer primary key autoincrement,
    sequence_id integer not null references sequences (id) on delete cascade,
    position integer not null,
    day_offset integer not null check (day_offset between 0 and 365),
    kind text not null default 'task' check (kind in ('task', 'mail_draft')),
    text text not null,
    draft text
);
create index sequence_steps_sequence on sequence_steps (sequence_id, position);

create table sequence_enrollments (
    id integer primary key autoincrement,
    sequence_id integer not null references sequences (id) on delete cascade,
    owner_id integer not null references users (id) on delete cascade,
    contact_id integer not null references contact_refs (id) on update cascade on delete cascade,
    deal_id integer references deals (id) on delete set null,
    status text not null default 'active' check (status in ('active', 'stopped', 'completed')),
    started_at integer not null,
    stopped_at integer
);
create index sequence_enrollments_active on sequence_enrollments (status, started_at);

-- One row per step already turned into a task; the key makes a replay a no-op.
create table sequence_runs (
    enrollment_id integer not null references sequence_enrollments (id) on delete cascade,
    step_id integer not null references sequence_steps (id) on delete cascade,
    task_id integer,
    created_at integer not null,
    primary key (enrollment_id, step_id)
);
