// Automation engine (CRM-2). Events come from audit_log (every record mutation
// already writes one), so no mutation site is touched. A tick turns new audit
// rows and due tasks into deliveries, runs the task action, then sends the
// webhooks that are due, with bounded retries.
import type { Db } from "../db/open.ts";
import { EgressBlockedError } from "../net/egress.ts";
import { createRecord } from "../records/service.ts";
import { open, sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "./sign.ts";

export const MAX_ATTEMPTS = 4;
/** Wait before attempt n+1 after attempt n failed (ms). */
export const BACKOFF_MS = [30_000, 120_000, 480_000] as const;
const BATCH = 200;

export type Condition = {
  field: string;
  op: "eq" | "neq";
  value: string | number | boolean | null;
};

type Rule = {
  id: number;
  owner_id: number;
  trigger: string;
  conditions_json: string;
  action: "webhook" | "create_task";
  task_text: string | null;
  task_due_days: number | null;
};

type Event = {
  key: string;
  type: string;
  ownerId: number | null;
  record: Record<string, unknown>;
  context: Record<string, unknown>;
};

const parse = (text: string | null): Record<string, unknown> | null => {
  if (text === null) return null;
  const v: unknown = JSON.parse(text);
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
};

type AuditRow = {
  id: number;
  action: string;
  entity: string;
  actor: string | null;
  before_json: string | null;
  after_json: string | null;
};

/** Map one audit row to an event; null when no trigger covers it. */
function eventOf(row: AuditRow): Event | null {
  // An action run by an automation never starts another one (no loops).
  if (row.actor?.startsWith("automation:")) return null;
  const after = parse(row.after_json);
  const before = parse(row.before_json);
  if (!after) return null;
  const ownerId =
    typeof after["owner_id"] === "number" ? after["owner_id"] : null;
  const make = (
    type: string,
    context: Record<string, unknown> = {},
  ): Event => ({
    key: `audit:${row.id}`,
    type,
    ownerId,
    record: after,
    context: { ...after, ...context },
  });
  if (row.entity === "deals" && row.action === "update" && before) {
    return before["stage"] !== after["stage"]
      ? make("deal.stage_changed", { previous_stage: before["stage"] ?? null })
      : null;
  }
  if (row.action !== "create") return null;
  if (row.entity === "contacts") return make("contact.created");
  if (row.entity === "tasks") return make("task.created");
  return null;
}

const matches = (conditions: Condition[], context: Record<string, unknown>) =>
  conditions.every((c) => {
    const equal = (context[c.field] ?? null) === c.value;
    return c.op === "eq" ? equal : !equal;
  });

function runTask(db: Db, rule: Rule, event: Event, now: number): string | null {
  const contactId =
    event.type === "contact.created"
      ? event.record["id"]
      : event.record["contact_id"];
  if (typeof contactId !== "number") return "The event has no contact.";
  const due =
    rule.task_due_days === null
      ? null
      : new Date(now + rule.task_due_days * 86_400_000).toISOString();
  createRecord(
    db,
    "tasks",
    { contact_id: contactId, text: rule.task_text ?? "", due_date: due },
    `automation:${rule.id}`,
    rule.owner_id,
  );
  return null;
}

function handle(db: Db, event: Event, now: number): void {
  if (event.ownerId === null) return;
  const rules = db
    .prepare(
      `select id, owner_id, trigger, conditions_json, action, task_text, task_due_days
       from automations where enabled = 1 and trigger = ? and owner_id = ?`,
    )
    .all(event.type, event.ownerId) as Rule[];
  for (const rule of rules) {
    if (
      !matches(JSON.parse(rule.conditions_json) as Condition[], event.context)
    )
      continue;
    const payload = JSON.stringify({
      event: event.type,
      occurred_at: new Date(now).toISOString(),
      record: event.record,
    });
    const inserted = db
      .prepare(
        `insert or ignore into automation_deliveries
           (automation_id, event_key, payload_json, next_attempt_at, created_at)
         values (?, ?, ?, ?, ?)`,
      )
      .run(rule.id, event.key, payload, now, now);
    if (inserted.changes === 0 || rule.action !== "create_task") continue;
    const error = runTask(db, rule, event, now);
    db.prepare(
      `update automation_deliveries set status = ?, attempts = 1, error = ?, finished_at = ?
       where automation_id = ? and event_key = ?`,
    ).run(error === null ? "sent" : "failed", error, now, rule.id, event.key);
  }
}

/** Turn audit rows after the cursor, then overdue tasks, into deliveries. */
export function collectEvents(db: Db, now: number): void {
  db.transaction(() => {
    const cursor = (
      db.prepare("select last_audit_id from automation_cursor").get() as {
        last_audit_id: number;
      }
    ).last_audit_id;
    const rows = db
      .prepare(
        `select id, action, entity, actor, before_json, after_json from audit_log
         where id > ? order by id limit ?`,
      )
      .all(cursor, BATCH) as AuditRow[];
    for (const row of rows) {
      const event = eventOf(row);
      if (event) handle(db, event, now);
    }
    const last = rows.at(-1);
    if (last)
      db.prepare("update automation_cursor set last_audit_id = ?").run(last.id);

    const due = db
      .prepare(
        `select id, contact_id, text, due_date, owner_id from tasks
         where done_date is null and due_date is not null and due_date <= ?`,
      )
      .all(new Date(now).toISOString()) as Record<string, unknown>[];
    for (const task of due) {
      handle(
        db,
        {
          key: `due:${String(task["id"])}`,
          type: "task.due",
          ownerId:
            typeof task["owner_id"] === "number" ? task["owner_id"] : null,
          record: task,
          context: task,
        },
        now,
      );
    }
  })();
}

export type SendDeps = {
  db: Db;
  /** Session secret that seals the webhook secrets. */
  secret: string;
  /** Egress-guarded fetch (allowlist, pinned address, no redirect). */
  fetchImpl: typeof fetch;
  now: () => number;
};

type Due = {
  id: number;
  attempts: number;
  payload_json: string;
  webhook_url: string;
  secret_sealed: string;
};

/** Send every due webhook once; schedule a bounded retry on failure. */
export async function sendDue({
  db,
  secret,
  fetchImpl,
  now,
}: SendDeps): Promise<void> {
  const rows = db
    .prepare(
      `select d.id, d.attempts, d.payload_json, a.webhook_url, a.secret_sealed
       from automation_deliveries d join automations a on a.id = d.automation_id
       where d.status = 'pending' and d.next_attempt_at <= ? and a.enabled = 1
         and a.action = 'webhook' and a.webhook_url is not null and a.secret_sealed is not null
       order by d.id limit 20`,
    )
    .all(now()) as Due[];
  for (const row of rows) {
    const key = open(secret, row.secret_sealed);
    const attempts = row.attempts + 1;
    let httpStatus: number | null = null;
    let error: string | null = null;
    let final = false;
    if (key === null) {
      error = "The signing secret cannot be read.";
      final = true;
    } else {
      const timestamp = String(Math.floor(now() / 1000));
      try {
        const res = await fetchImpl(row.webhook_url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            [TIMESTAMP_HEADER]: timestamp,
            [SIGNATURE_HEADER]: sign(key, timestamp, row.payload_json),
            "x-cosmo-delivery": String(row.id),
          },
          body: row.payload_json,
        });
        httpStatus = res.status;
        if (res.status < 200 || res.status >= 300) error = `HTTP ${res.status}`;
      } catch (e) {
        error = e instanceof Error ? e.message.slice(0, 200) : "Request failed";
        final = e instanceof EgressBlockedError;
      }
    }
    const done = error === null;
    const stop = done || final || attempts >= MAX_ATTEMPTS;
    db.prepare(
      `update automation_deliveries
       set status = ?, attempts = ?, http_status = ?, error = ?, next_attempt_at = ?, finished_at = ?
       where id = ?`,
    ).run(
      done ? "sent" : stop ? "failed" : "pending",
      attempts,
      httpStatus,
      error,
      now() + (BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)] ?? 0),
      stop ? now() : null,
      row.id,
    );
  }
}

export async function tick(deps: SendDeps): Promise<void> {
  collectEvents(deps.db, deps.now());
  await sendDue(deps);
}
