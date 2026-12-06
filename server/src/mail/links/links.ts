// Mail links: a stored link between a mail and a CRM record made from it
// (PRD 15 I5). Every function takes the user id and only touches that user's
// rows, so a foreign id behaves like a missing one.

import { writeAudit } from "../../audit.ts";
import type { Db } from "../../db/open.ts";
import { boundClause, msOf, type Bound } from "../../hub/keyset.ts";

export const ENTITY_TYPES = ["task", "deal", "note", "contact"] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export type MailLink = {
  id: number;
  account_id: string;
  message_id: string;
  thread_id: string | null;
  entity_type: EntityType;
  entity_id: number;
  created_at: string;
};

export type NewLink = {
  accountId: string;
  messageId: string;
  threadId?: string | null;
  entityType: EntityType;
  entityId: number;
};

const ENTITY_TABLES: Record<EntityType, string> = {
  task: "tasks",
  deal: "deals",
  note: "contact_notes",
  contact: "contact_refs",
};

/**
 * Whether the record a link points at exists. Records are shared by every
 * user (PRD D4), so existence is the only check; the table name comes from
 * this fixed map, never from a request.
 */
export function entityExists(
  db: Db,
  entityType: EntityType,
  entityId: number,
): boolean {
  return (
    db
      .prepare(`select 1 from ${ENTITY_TABLES[entityType]} where id = ?`)
      .get(entityId) !== undefined
  );
}

const COLUMNS =
  "id, account_id, message_id, thread_id, entity_type, entity_id, created_at";

/** Store a link; the same (message, record) pair twice returns the first row. */
export function createLink(
  db: Db,
  userId: number,
  actor: string | null,
  input: NewLink,
): MailLink {
  return db.transaction(() => {
    const existing = db
      .prepare(
        `select ${COLUMNS} from mail_links
         where user_id = ? and message_id = ? and entity_type = ? and entity_id = ?`,
      )
      .get(userId, input.messageId, input.entityType, input.entityId) as
      MailLink | undefined;
    if (existing) return existing;
    const { lastInsertRowid } = db
      .prepare(
        `insert into mail_links
           (user_id, account_id, message_id, thread_id, entity_type, entity_id)
         values (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        userId,
        input.accountId,
        input.messageId,
        input.threadId ?? null,
        input.entityType,
        input.entityId,
      );
    const row = db
      .prepare(`select ${COLUMNS} from mail_links where id = ?`)
      .get(Number(lastInsertRowid)) as MailLink;
    writeAudit(db, {
      actor,
      action: "create",
      entity: "mail_links",
      recordId: row.id,
      after: row,
    });
    return row;
  })();
}

export function listByMessage(
  db: Db,
  userId: number,
  accountId: string,
  messageId: string,
): MailLink[] {
  return db
    .prepare(
      `select ${COLUMNS} from mail_links
       where user_id = ? and account_id = ? and message_id = ? order by id`,
    )
    .all(userId, accountId, messageId) as MailLink[];
}

export function listByEntity(
  db: Db,
  userId: number,
  entityType: EntityType,
  entityId: number,
): MailLink[] {
  return db
    .prepare(
      `select ${COLUMNS} from mail_links
       where user_id = ? and entity_type = ? and entity_id = ? order by id`,
    )
    .all(userId, entityType, entityId) as MailLink[];
}

/** Remove one of the user's links; false when it is not theirs or not there. */
export function deleteLink(
  db: Db,
  userId: number,
  actor: string | null,
  id: number,
): boolean {
  return db.transaction(() => {
    const row = db
      .prepare(`select ${COLUMNS} from mail_links where id = ? and user_id = ?`)
      .get(id, userId) as MailLink | undefined;
    if (!row) return false;
    db.prepare("delete from mail_links where id = ?").run(id);
    writeAudit(db, {
      actor,
      action: "delete",
      entity: "mail_links",
      recordId: id,
      before: row,
    });
    return true;
  })();
}

export type TimelineLink = MailLink & { ts: number };

/**
 * The user's links to a contact or to the contact's notes, tasks and deals,
 * newest first (HUB-6). Only the user's own rows, whatever the contact.
 */
export function listForContactTimeline(
  db: Db,
  userId: number,
  contactId: number,
  bound: Bound | null,
  limit: number,
): TimelineLink[] {
  const ts = msOf("l.created_at");
  const b = boundClause(bound, ts, "cast(l.id as text)");
  return db
    .prepare(
      `select l.id, l.account_id, l.message_id, l.thread_id, l.entity_type,
              l.entity_id, l.created_at, ${ts} as ts
         from mail_links l
        where l.user_id = ? and ${b.sql}
          and ((l.entity_type = 'contact' and l.entity_id = ?)
            or (l.entity_type = 'task' and l.entity_id in
                  (select id from tasks where contact_id = ?))
            or (l.entity_type = 'note' and l.entity_id in
                  (select id from contact_notes where contact_id = ?))
            or (l.entity_type = 'deal' and l.entity_id in
                  (select d.id from deals d,
                          json_each(coalesce(d.contact_ids, '[]')) j
                    where j.value = ?)))
        order by ts desc, cast(l.id as text) desc limit ?`,
    )
    .all(
      userId,
      ...b.params,
      contactId,
      contactId,
      contactId,
      contactId,
      Math.min(Math.max(limit, 1), 200),
    ) as TimelineLink[];
}
