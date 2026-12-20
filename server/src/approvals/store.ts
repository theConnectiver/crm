import type { Db } from "../db/open.ts";
import { redact, redactText } from "./redact.ts";

export const APPROVAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const APPROVAL_MAX_PENDING = 20;

export type Risk = "high" | "medium";

export const STATUSES = [
  "pending",
  "approved",
  "rejected",
  "expired",
  "executed",
  "failed",
] as const;
export type ApprovalStatus = (typeof STATUSES)[number];

/** Who is calling when it is not a session: what is stored to replay the call. */
export type StoredPrincipal =
  | {
      /** Held by the server itself for a session user: runs a registered handler, no HTTP replay. */
      kind: "internal";
      userId: number;
    }
  | {
      kind: "token";
      id: number;
      scope: string;
      domains: string[] | null;
    }
  | {
      /** An OAuth access token: replayed as this user with the grant's scopes. */
      kind: "oauth";
      grantId: number;
      clientId: string;
      userId: number;
      scopes: string[];
    };

type Row = {
  id: number;
  created_at: number;
  requester: string;
  principal_json: string;
  user_id: number | null;
  method: string;
  url: string;
  body_json: string | null;
  replay_json: string | null;
  summary: string;
  preview_json: string | null;
  status: ApprovalStatus;
  decided_by: string | null;
  decided_at: number | null;
  result_status: number | null;
  result_body: string | null;
  expires_at: number;
  risk: Risk;
};

export type PendingAction = {
  id: number;
  createdAt: string;
  requester: string;
  userId: number | null;
  method: string;
  url: string;
  body: unknown;
  summary: string;
  preview: unknown;
  status: ApprovalStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  resultStatus: number | null;
  resultBody: unknown;
  expiresAt: string;
  risk: Risk;
};

const iso = (ms: number | null) =>
  ms === null ? null : new Date(ms).toISOString();
const parse = (text: string | null): unknown => {
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
};

export function toAction(row: Row): PendingAction {
  return {
    id: row.id,
    createdAt: iso(row.created_at)!,
    requester: row.requester,
    userId: row.user_id,
    method: row.method,
    url: row.url,
    body: parse(row.body_json),
    summary: row.summary,
    preview: parse(row.preview_json),
    status: row.status,
    decidedBy: row.decided_by,
    decidedAt: iso(row.decided_at),
    resultStatus: row.result_status,
    resultBody: parse(row.result_body),
    expiresAt: iso(row.expires_at)!,
    risk: row.risk,
  };
}

export type NewAction = {
  requester: string;
  principal: StoredPrincipal;
  userId: number | null;
  method: string;
  url: string;
  body: unknown;
  summary: string;
  preview: unknown;
  risk: Risk;
};

export function createApprovalStore(
  db: Db,
  now: () => number,
  limits: { ttlMs: number; maxPending: number } = {
    ttlMs: APPROVAL_TTL_MS,
    maxPending: APPROVAL_MAX_PENDING,
  },
  /** Called with the owner of every row whose status changed (null: no user). */
  onChange: (userId: number | null) => void = () => {},
) {
  const get = (id: number): Row | undefined =>
    db.prepare("select * from pending_actions where id = ?").get(id) as
      Row | undefined;

  /** Pending rows past their deadline become `expired`. */
  const expireDue = () => {
    const rows = db
      .prepare(
        "update pending_actions set status = 'expired', replay_json = null where status = 'pending' and expires_at <= ? returning user_id",
      )
      .all(now()) as { user_id: number | null }[];
    for (const owner of new Set(rows.map((r) => r.user_id))) onChange(owner);
    return rows.length;
  };

  return {
    create(action: NewAction): PendingAction {
      const row = db
        .prepare(
          `insert into pending_actions
             (created_at, requester, principal_json, user_id, method, url, body_json, replay_json, summary, preview_json, expires_at, risk)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) returning *`,
        )
        .get(
          now(),
          action.requester,
          JSON.stringify(action.principal),
          action.userId,
          action.method,
          action.url,
          action.body === undefined
            ? null
            : JSON.stringify(redact(action.body)),
          action.body === undefined ? null : JSON.stringify(action.body),
          action.summary,
          action.preview === undefined ? null : JSON.stringify(action.preview),
          now() + limits.ttlMs,
          action.risk,
        ) as Row;
      onChange(action.userId);
      return toAction(row);
    },

    /** Expires due rows now (the server calls it on a timer). */
    expireDue,

    /** True when this requester already holds the maximum of pending actions. */
    atCap(requester: string): boolean {
      expireDue();
      const row = db
        .prepare(
          "select count(*) as n from pending_actions where requester = ? and status = 'pending'",
        )
        .get(requester) as { n: number };
      return row.n >= limits.maxPending;
    },

    maxPending: limits.maxPending,

    find(id: number): PendingAction | undefined {
      expireDue();
      const row = get(id);
      return row && toAction(row);
    },

    principalOf(id: number): StoredPrincipal | undefined {
      const row = get(id);
      return row && (JSON.parse(row.principal_json) as StoredPrincipal);
    },

    list(filter: {
      status?: ApprovalStatus;
      userId?: number;
      requester?: string;
      limit: number;
      offset: number;
    }): PendingAction[] {
      expireDue();
      const where: string[] = [];
      const args: (string | number)[] = [];
      if (filter.status) {
        where.push("status = ?");
        args.push(filter.status);
      }
      if (filter.userId !== undefined) {
        where.push("user_id = ?");
        args.push(filter.userId);
      }
      if (filter.requester !== undefined) {
        where.push("requester = ?");
        args.push(filter.requester);
      }
      const rows = db
        .prepare(
          `select * from pending_actions ${where.length ? `where ${where.join(" and ")}` : ""}
           order by id desc limit ? offset ?`,
        )
        .all(...args, filter.limit, filter.offset) as Row[];
      return rows.map(toAction);
    },

    /** pending -> approved or rejected, once; false when it was not pending. */
    decide(id: number, to: "approved" | "rejected", by: string): boolean {
      expireDue();
      const row = db
        .prepare(
          "update pending_actions set status = ?, decided_by = ?, decided_at = ?, replay_json = case when ? = 'rejected' then null else replay_json end where id = ? and status = 'pending' and expires_at > ? returning user_id",
        )
        .get(to, by, now(), to, id, now()) as
        { user_id: number | null } | undefined;
      if (row) onChange(row.user_id);
      return row !== undefined;
    },

    /** The real request body, kept only while the action can still run. */
    replayBodyOf(id: number): string | null {
      const row = get(id);
      return row?.status === "approved" ? row.replay_json : null;
    },

    finish(id: number, status: number, body: string): "executed" | "failed" {
      const outcome: "executed" | "failed" =
        status >= 200 && status < 300 ? "executed" : "failed";
      const row = db
        .prepare(
          "update pending_actions set status = ?, result_status = ?, result_body = ?, replay_json = null where id = ? returning user_id",
        )
        .get(outcome, status, redactText(body).text, id) as
        { user_id: number | null } | undefined;
      if (row) onChange(row.user_id);
      return outcome;
    },
  };
}

export type ApprovalStore = ReturnType<typeof createApprovalStore>;
