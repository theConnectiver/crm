// Mail links: a stored link between a mail and a CRM record made from it
// (PRD 15 I5). Every function takes the user id and only touches that user's
// rows, so a foreign id behaves like a missing one.

import { writeAudit } from "../../audit.ts";
import type { Db } from "../../db/open.ts";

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
