// AI-1: the read side of the agent events feed. One scan over the append-only
// table (migration 0065), then each event is filtered by the reader's own
// rights: the role's grants (auth/roles.ts) and, for an OAuth caller, the
// scopes of the grant (oauth/scopes.ts). A record event is delivered only when
// the reader could read that record today through the records routes; mail and
// approval events never leave their user. Filtered-out rows still advance the
// cursor, so the agent never re-scans them.

import type { Access } from "../auth/roles.ts";
import type { Db } from "../db/open.ts";
import { readScopeForEntity, satisfies } from "../oauth/scopes.ts";
import { entityOf } from "../records/entities.ts";
import { fetchRow, ownerInScope } from "../records/service.ts";

export type FeedReader = {
  userId: number;
  access: Access;
  /** Scopes of the OAuth grant; null for a browser session (no scope limit). */
  scopes: readonly string[] | null;
};

export type FeedEvent =
  | {
      id: number;
      at: string;
      kind: "record";
      entity: string;
      recordId: number;
      action: "create" | "update";
    }
  | {
      id: number;
      at: string;
      kind: "mail";
      emailId: string;
      subject: string;
      from: string;
      receivedAt: string;
    }
  | {
      id: number;
      at: string;
      kind: "approval";
      approvalId: number;
      decision: "approved" | "rejected";
      outcome?: "executed" | "failed";
      resultStatus?: number;
      resultBody?: unknown;
    };

type Row = {
  id: number;
  at: string;
  kind: string;
  user_id: number | null;
  data_json: string;
};

const parse = (text: string): Record<string, unknown> => {
  try {
    const value = JSON.parse(text) as unknown;
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

const parseBody = (value: unknown): unknown => {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
};

/** True when the reader could read this record today (role grant, owner scope, OAuth scope). */
function canReadRecord(
  db: Db,
  reader: FeedReader,
  entity: string,
  recordId: number,
): boolean {
  const grant = reader.access.grant(entity, "read");
  if (!grant) return false;
  if (reader.scopes !== null) {
    const needed = readScopeForEntity(entity);
    if (!needed || !satisfies(reader.scopes, needed)) return false;
  }
  if (grant.ownerIds === null) return true;
  try {
    const entityDef = entityOf(entity);
    const row = fetchRow(db, entityDef, recordId);
    return (
      row !== undefined &&
      ownerInScope(row, grant.ownerIds, entityDef.ownerColumn)
    );
  } catch {
    return false;
  }
}

function toEvent(db: Db, reader: FeedReader, row: Row): FeedEvent | undefined {
  const data = parse(row.data_json);
  const base = { id: row.id, at: row.at };
  if (row.kind === "record") {
    // A record event is global by design; anything else is refused.
    if (row.user_id !== null) return undefined;
    const entity = typeof data["entity"] === "string" ? data["entity"] : "";
    const recordId = Number(data["recordId"]);
    const action = data["action"];
    if (
      !Number.isInteger(recordId) ||
      (action !== "create" && action !== "update") ||
      !canReadRecord(db, reader, entity, recordId)
    ) {
      return undefined;
    }
    return { ...base, kind: "record", entity, recordId, action };
  }
  // Mail and approval events belong to one user and never leave it.
  if (row.user_id !== reader.userId) return undefined;
  if (row.kind === "mail") {
    if (reader.scopes !== null && !satisfies(reader.scopes, "mail:read"))
      return undefined;
    const emailId = typeof data["emailId"] === "string" ? data["emailId"] : "";
    const receivedAt = Number(data["receivedAt"]);
    if (!emailId || !Number.isFinite(receivedAt)) return undefined;
    return {
      ...base,
      kind: "mail",
      emailId,
      subject: typeof data["subject"] === "string" ? data["subject"] : "",
      from: typeof data["from"] === "string" ? data["from"] : "",
      receivedAt: new Date(receivedAt).toISOString(),
    };
  }
  if (row.kind === "approval") {
    const approvalId = Number(data["approvalId"]);
    const decision = data["decision"];
    if (
      !Number.isInteger(approvalId) ||
      (decision !== "approved" && decision !== "rejected")
    ) {
      return undefined;
    }
    const outcome = data["outcome"];
    const resultStatus = Number(data["resultStatus"]);
    return {
      ...base,
      kind: "approval",
      approvalId,
      decision,
      ...(outcome === "executed" || outcome === "failed" ? { outcome } : {}),
      ...(Number.isInteger(resultStatus) ? { resultStatus } : {}),
      ...(data["resultBody"] !== undefined
        ? { resultBody: parseBody(data["resultBody"]) }
        : {}),
    };
  }
  return undefined;
}

/**
 * The events after `afterId` (exclusive) that this reader may see, and the id
 * the next call must pass as cursor: the last row scanned, filtered or not.
 */
export function scanEvents(
  db: Db,
  reader: FeedReader,
  afterId: number,
  limit: number,
): { events: FeedEvent[]; lastId: number } {
  const rows = db
    .prepare(
      `select id, at, kind, user_id, data_json from agent_events
        where id > ? and (user_id is null or user_id = ?)
        order by id asc limit ?`,
    )
    .all(afterId, reader.userId, limit) as Row[];
  const events: FeedEvent[] = [];
  let lastId = afterId;
  for (const row of rows) {
    lastId = row.id;
    const event = toEvent(db, reader, row);
    if (event) events.push(event);
  }
  return { events, lastId };
}

/** The cursor of a first call: only events from now on are returned. */
export function currentCursor(db: Db): number {
  const row = db
    .prepare("select coalesce(max(id), 0) as id from agent_events")
    .get() as { id: number };
  return row.id;
}
