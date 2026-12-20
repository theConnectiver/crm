-- AI-1: the agent events feed behind the MCP tool wait_for_events. One
-- append-only table, one cursor (the row id), three kinds of events. Record
-- events name no user (user_id null): the reader's own rights filter them when
-- the feed is read. Mail and approval events belong to one user and never leave
-- it. The payload carries ids and headers only, never a mail body: the agent
-- refetches through the normal tools, which apply its own scope.
-- user_id is a plain integer, like pending_actions.user_id and unlike the
-- record tables: no foreign key, so the append-only trail survives the
-- deletion of an account exactly as audit_log and the approval queue do, and
-- account ownership cleanup (admin/accountsCore.ts) never touches it. (Edited
-- in place before this migration left the feature branch.)
create table agent_events (
  id integer primary key autoincrement,
  at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  kind text not null check (kind in ('record', 'mail', 'approval')),
  user_id integer,
  data_json text not null check (json_valid(data_json) and json_type(data_json) = 'object')
);

create index agent_events_user_idx on agent_events (user_id, id);
