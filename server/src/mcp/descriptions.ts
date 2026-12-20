// See adr/ADR-020-mcp-server-from-openapi.md
/**
 * Hand-written knowledge the OpenAPI document cannot carry: which operations
 * are not exposed to MCP (and why), nicer tool names, descriptions where the
 * summary is weak, and the annotation exceptions. Keys are "METHOD /path" in
 * the OpenAPI spelling ({param}).
 */

/** Operations that are deliberately not tools. Every entry needs a reason. */
export const EXCLUDED: ReadonlyMap<string, string> = new Map([
  [
    "GET /api/quotes/{id}/pdf",
    "Binary PDF download; use quotes_get for the lines and totals.",
  ],
  [
    "POST /api/auth/login",
    "Browser login by cookie; MCP callers bring a Bearer token.",
  ],
  [
    "GET /auth/session",
    "Describes the browser cookie session; meaningless for a token.",
  ],
  ["POST /auth/logout", "Ends a browser cookie session."],
  [
    "POST /auth/tokens",
    "Credential management is a human decision; a client must not mint its own keys.",
  ],
  ["GET /auth/tokens", "Credential management (see POST /auth/tokens)."],
  [
    "DELETE /auth/tokens/{id}",
    "Credential management (see POST /auth/tokens).",
  ],
  ["GET /healthz", "Infrastructure probe, not CRM data."],
  [
    "GET /openapi.json",
    "The tool list is itself generated from this document.",
  ],
  [
    "GET /api/events",
    "Server-sent events stream; MCP calls are request/response.",
  ],
  [
    "GET /api/feeds/ics/{token}/calendar.ics",
    "Public calendar download whose secret is the URL; text/calendar, not JSON.",
  ],
  [
    "GET /api/booking/{token}",
    "Public booking page of a visitor; the secret is the URL and no account may use it.",
  ],
  [
    "POST /api/booking/{token}/book",
    "Public booking by a visitor; the secret is the URL and no account may use it.",
  ],
  [
    "POST /api/attachments",
    "File upload; MCP tool arguments are JSON, not binary.",
  ],
  [
    "GET /api/attachments/{id}",
    "Binary download; not representable as a tool result.",
  ],
  [
    "POST /api/mail/accounts/{accountId}/blobs",
    "Raw binary upload of a mail attachment.",
  ],
  [
    "GET /api/mail/accounts/{accountId}/blobs/{blobId}",
    "Binary download of an attachment or raw message.",
  ],
  [
    "GET /api/mail/accounts/{accountId}/messages/{messageId}/render",
    "HTML document meant for a sandboxed browser frame; use mail_messages_content_get.",
  ],
  ["GET /api/push/public-key", "Web Push registration of a browser."],
  ["GET /api/push/subscriptions", "Web Push devices are browsers."],
  ["POST /api/push/subscriptions", "Web Push registration of a browser."],
  ["DELETE /api/push/subscriptions", "Web Push registration of a browser."],
  [
    "POST /api/push/test",
    "Notifies the user's browsers; only meaningful to a browser.",
  ],
  ["GET /api/settings/sessions", "Lists browser cookie sessions."],
  ["DELETE /api/settings/sessions/{id}", "Ends a browser cookie session."],
  [
    "POST /api/approvals/{id}/approve",
    "Human decision: approving is session-only and a Bearer caller must never approve its own held action.",
  ],
  [
    "POST /api/approvals/{id}/reject",
    "Human decision: rejecting is session-only and left to the user in the CRM.",
  ],
  [
    "POST /api/assistant/tasks",
    "Session-only: the assistant must not queue tasks for itself; the owner queues them in the CRM.",
  ],
  [
    "GET /api/assistant/tasks",
    "Session-only: the owner's task list and the assistant on/off state, shown in the CRM.",
  ],
  [
    "GET /api/assistant/tasks/{id}",
    "Session-only: the owner's task trace in the CRM.",
  ],
  ["GET /mcp", "The MCP endpoint itself."],
  ["POST /mcp", "The MCP endpoint itself."],
  ["DELETE /mcp", "The MCP endpoint itself."],
]);

/** Path prefixes never exposed (OAuth endpoints and discovery documents). */
export const EXCLUDED_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ["/oauth", "OAuth endpoints are for the authorization flow, not for tools."],
  ["/.well-known/", "Discovery documents are for clients, not tools."],
];

export function exclusionReason(
  method: string,
  url: string,
): string | undefined {
  const exact = EXCLUDED.get(`${method} ${url}`);
  if (exact) return exact;
  return EXCLUDED_PREFIXES.find(([prefix]) => url.startsWith(prefix))?.[1];
}

/** Path segments that name an action rather than a resource: no "_create" suffix. */
export const ACTION_SEGMENTS = new Set([
  "send",
  "cancel",
  "retry",
  "reply",
  "undo",
  "answer",
  "merge",
  "reconcile",
  "repair",
  "test",
  "adopt",
  "actions",
  "password",
]);

/** Explicit names where the derived one reads badly. */
export const NAME_OVERRIDES: ReadonlyMap<string, string> = new Map([
  ["POST /api/contacts/{id}/messages", "contacts_send_message"],
  ["POST /api/mail/accounts/{accountId}/messages/actions", "mail_messages_act"],
  [
    "POST /api/mail/accounts/{accountId}/messages/{messageId}/invitation/answer",
    "mail_invitation_answer",
  ],
  [
    "POST /api/mail/accounts/{accountId}/messages/{messageId}/appointments",
    "mail_messages_appointments_detect",
  ],
  [
    "GET /api/mail/accounts/{accountId}/messages/{emailId}/reply",
    "mail_messages_reply_context",
  ],
  [
    "GET /api/mail/accounts/{accountId}/messages/{messageId}/content",
    "mail_messages_read",
  ],
  ["GET /api/search", "search_records"],
  ["GET /api/agent-events", "wait_for_events"],
  ["GET /api/reports/forecast", "reports_forecast_get"],
  ["GET /api/search/messaging", "search_messaging"],
  ["GET /api/people", "people_resolve"],
  ["GET /api/contacts/{id}/timeline", "contacts_timeline_get"],
  ["GET /api/companies/{id}/hub", "companies_hub_get"],
  ["GET /api/contacts/{id}/compose-context", "contacts_compose_context_get"],
  [
    "GET /api/mail/accounts/{accountId}/messages/{messageId}/invitation",
    "mail_messages_invitation_get",
  ],
  ["GET /api/sync/status", "sync_status_get"],
  [
    "GET /api/settings/accounts/{accountId}/auto-reply",
    "settings_auto_reply_get",
  ],
  [
    "GET /api/settings/accounts/{accountId}/identities/{identityId}/signature",
    "settings_identities_signature_get",
  ],
  ["GET /api/push/prefs", "push_prefs_get"],
  ["GET /api/intake/prefs", "intake_prefs_get"],
  ["GET /api/calendar/accounts/{accountId}/ics-feed", "calendar_ics_feed_get"],
  [
    "GET /api/calendar/accounts/{accountId}/booking-link",
    "calendar_booking_link_get",
  ],
  ["GET /api/phones/account", "phones_account_get"],
  ["GET /api/admin/ai-access", "admin_ai_access_get"],
  ["GET /api/admin/domains/{id}/dns", "admin_domains_dns_get"],
  ["GET /api/admin/domains/{id}/dns/check", "admin_domains_dns_check"],
  ["GET /api/admin/spam/settings", "admin_spam_settings_get"],
  ["GET /api/admin/spam/learning", "admin_spam_learning_get"],
  [
    "GET /api/admin/spam/accounts/{accountId}/senders/{list}",
    "admin_spam_senders_list",
  ],
  ["GET /api/admin/spam/ips/{list}", "admin_spam_ips_list"],
  ["GET /api/admin/reports/{family}/{direction}", "admin_reports_list"],
]);

/** POST operations that only read: no side effect. */
export const READ_ONLY_POSTS = new Set([
  "POST /api/mail/accounts/{accountId}/messages/{messageId}/appointments",
  "POST /api/sync/reconcile",
]);

/** Operations with an outside effect or loss that a model must treat with care, besides DELETE and admin writes. */
export const DESTRUCTIVE_EXTRA = new Set([
  "POST /api/contacts/merge",
  "POST /api/contacts/{id}/messages",
  "POST /api/mail/accounts/{accountId}/send",
  "POST /api/mail/accounts/{accountId}/messages/actions",
  "POST /api/mail/accounts/{accountId}/messages/{messageId}/invitation/answer",
  "POST /api/calendar/accounts/{accountId}/events/{eventId}/reply",
  "POST /api/calendar/accounts/{accountId}/appointments",
  "PATCH /api/calendar/accounts/{accountId}/appointments/{uid}",
  "POST /api/calendar/accounts/{accountId}/appointments/{uid}/cancel",
  "POST /api/sync/repair",
  "POST /api/intake/{id}/undo",
  "PUT /api/settings/accounts/{accountId}/auto-reply",
  "POST /api/settings/accounts/{accountId}/filters",
  "PUT /api/settings/accounts/{accountId}/filters/{filterId}",
  "PATCH /api/settings/accounts/{accountId}/filters/{filterId}",
]);

/** Operations that reach people outside the CRM (mail, invitations). */
export const OPEN_WORLD = new Set([
  "POST /api/contacts/{id}/messages",
  "POST /api/mail/accounts/{accountId}/send",
  "POST /api/mail/accounts/{accountId}/messages/{messageId}/invitation/answer",
  "POST /api/calendar/accounts/{accountId}/events/{eventId}/reply",
  "POST /api/calendar/accounts/{accountId}/appointments",
  "PATCH /api/calendar/accounts/{accountId}/appointments/{uid}",
  "POST /api/calendar/accounts/{accountId}/appointments/{uid}/cancel",
  "GET /api/admin/domains/{id}/dns/check",
]);

/** Descriptions for operations whose summary is too short to drive a model. Key: tool name. */
export const DESCRIPTIONS: Readonly<Record<string, string>> = {
  contacts_merge:
    "Merge two contacts that are the same person: the winner keeps its values and takes what it lacks (e-mails, phones, empty fields, tags); the loser's notes, tasks, deals and appointments move to the winner, then the loser is deleted, on the address book too. Find duplicates with contacts_list first. Irreversible. The body names the winner and the loser (see its schema). Needs a user login; an API key is refused (403).",
  contacts_send_message:
    "Send an e-mail to one of a contact's addresses from one of the caller's identities, threaded on the last exchange. Use contacts_compose_context_get first to pick the address, identity and subject. Sends a real e-mail to an external person: confirm the content with the user. Replay-safe through the idempotency key in the body.",
  mail_send:
    "Send an e-mail from an identity of the mailbox (the copy goes to Sent). Use mail_identities_list for the sender and contacts_list or mail_recipients_list for recipients. Sends a real e-mail to external people and cannot be recalled: confirm the content with the user.",
  mail_messages_act:
    "Act on messages of a mailbox in bulk: markRead, markUnread, flag, unflag, move, archive, trash... Use mail_messages_list for the message ids. Moving or trashing changes the mailbox (destructive).",
  mail_invitation_answer:
    "Answer the calendar invitation (iMIP) carried by a mail with accepted, tentative or declined. Sends the answer to the organizer. Read the invitation first with mail_messages_invitation_get.",
  mail_messages_read:
    "Read one message: headers, sanitized HTML and text body, attachments list. Use after mail_messages_list.",
  mail_messages_appointments_detect:
    "Detect appointments proposed in the plain text of a message (French dates). Read-only despite POST: nothing is created; use calendar_appointments_create to book one.",
  mail_messages_reply_context:
    "What the composer fills to reply, reply to all or forward a message: recipients, subject, quoted text. Read-only; send with mail_send.",
  search_records:
    "Global search across companies, contacts, deals, tasks and notes: every word of q must appear. Start here when the user names a person, company or deal without an id. Optional resources (comma list) and max_results narrow it.",
  wait_for_events:
    "Long-poll for what happened in the CRM since a cursor: new mail received, records created or updated, and held approvals resolved (approved or rejected, with the outcome and its result). Answers at once when events are pending, otherwise waits up to wait_seconds (max 60) and answers empty. Pass the previous answer's nextCursor as cursor to get only what is new; without a cursor, only events from now on are returned. Each event carries ids and headers only: refetch the record or the message with the normal tools. The OAuth token needs at least one granted scope: a token with an empty scope set is refused (403) before any wait. Each event is then filtered by the caller's role and token scopes, so an agent only ever sees what its user may read. Read-only.",
  reports_forecast_get:
    "Sales forecast: open deals weighted by stage probability, grouped by stage and by month or quarter of the expected closing date. Read-only; use group=quarter for a coarser view.",
  search_messaging:
    "Search the caller's own mails and calendar events by words. Use for questions about what was written or scheduled.",
  people_resolve:
    "Resolve an e-mail address to the contact, company, open deals and tasks it belongs to, with the last 5 exchanges. Use when you hold an address and need the CRM context.",
  meta_schema_get:
    "The definition of one entity with its custom field definitions (names, types). Read it before creating or updating records that use custom_data.",
  meta_entities_list:
    "List the custom entity definitions of the CRM (metadata, not records).",
  meta_entities_create:
    "Create a custom entity definition (CRM metadata, admin).",
  meta_entities_get: "Read one custom entity definition by id.",
  meta_entities_update: "Update a custom entity definition.",
  meta_entities_delete: "Delete a custom entity definition.",
  meta_fields_list:
    "List custom field definitions (which fields extend which entity, with type and options).",
  meta_fields_create:
    "Add a custom field definition to an entity (CRM metadata, admin).",
  meta_fields_get: "Read one custom field definition by id.",
  meta_fields_update: "Update a custom field definition.",
  meta_fields_delete: "Delete a custom field definition.",
  meta_pipelines_list:
    "List the deal pipelines. Deals reference a pipeline and one of its stages.",
  meta_pipelines_create: "Create a deal pipeline (CRM metadata, admin).",
  meta_pipelines_get: "Read one deal pipeline by id.",
  meta_pipelines_update: "Update a deal pipeline.",
  meta_pipelines_delete: "Delete a deal pipeline.",
  meta_stages_list:
    "List the deal stages of the pipelines (names, order, win/lose flags). Use the stage value when creating or moving deals.",
  meta_stages_create:
    "Create a deal stage in a pipeline (CRM metadata, admin).",
  meta_stages_get: "Read one deal stage by id.",
  meta_stages_update: "Update a deal stage.",
  meta_stages_delete: "Delete a deal stage.",
  meta_views_list:
    "List saved list views (filters and columns saved by users).",
  meta_views_create: "Save a list view.",
  meta_views_get: "Read one saved list view by id.",
  meta_views_update: "Update a saved list view.",
  meta_views_delete: "Delete a saved list view.",
};

/** The filter syntax, repeated in every record list tool because models skip docs. */
export const FILTER_SYNTAX =
  'Filters go in `filters` as {"field@operator": "value"}; a bare field means eq. Operators: eq, neq, gt, gte, lt, lte, like, ilike (use % as wildcard, e.g. {"last_name@ilike":"%dupont%"}), in (comma list, e.g. {"id@in":"1,2,3"}), is (null or notnull, e.g. {"done_date@is":"null"}), cs (list contains, e.g. {"tags@cs":"{1,2}"}). Several filters combine with AND. `order` is column.asc or column.desc (comma separated). `limit` 1-1000 (default 25) and `offset` page through; the result\'s contentRange reads first-last/total. `q` is a text search on entities that support it.';
