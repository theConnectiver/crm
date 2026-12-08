-- Secrets never sit in the readable columns of the approval queue.
-- body_json now holds a redacted copy (what GET /api/approvals returns);
-- replay_json holds the real body, only while the action can still run, and is
-- never returned by the API. Rows written before this migration are scrubbed.

alter table pending_actions add column replay_json text;

update pending_actions
   set replay_json = case when status in ('pending', 'approved') then body_json end,
       body_json = null,
       result_body = null;

delete from idempotency_keys;
