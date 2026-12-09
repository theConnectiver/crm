-- Risk label of a held action (the action type decides it): the approvals list
-- groups by it. Rows held before this migration are labelled high, the cautious side.
alter table pending_actions add column risk text not null default 'high'
    check (risk in ('high', 'medium'));
