import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import { dryRun } from "../records/dryRun.ts";
import { entityOf, type Entity } from "../records/entities.ts";
import {
  encode,
  fetchRow,
  parseBody,
  quote,
  requireKnownOrganization,
  requireKnownOwner,
  translate,
  updateRecord,
  type NamedEntity,
  type RecordData,
} from "../records/service.ts";
import { validateCustom } from "../records/validateCustom.ts";
import {
  toAdminErrorEnvelope,
  type StalwartAdminClient,
} from "../stalwart/admin/index.ts";
import type { AdminErrorCode } from "../stalwart/admin/errors.ts";
import { throwOnSetFailures, type ContactCard } from "../stalwart/client.ts";
import { JmapProtocolError } from "../stalwart/errors.ts";
import { newContactCard, type MirrorInput } from "../stalwart/mapping.ts";
import { applyCard } from "../stalwart/reconcile.ts";
import { getSharedBook } from "../stalwart/sharedBook.ts";
import { updateContact as patchCard } from "../stalwart/update.ts";
import { cardStore } from "./bookCards.ts";
import { isBookReady, type BookInit } from "./ensureBook.ts";
import { isContactReferenced } from "./references.ts";
import {
  hasStalwartFields,
  parseStalwartFields,
  splitBody,
  STALWART_FIELDS,
} from "./fields.ts";

// Contact write-through (ADR-004, ADR-012). A create or an update goes to the
// shared address book on Stalwart first; the mirror row is then rewritten from
// the card read back, so a failure on Stalwart leaves the mirror untouched.
// A delete writes its audit entry (with the snapshot) first, then destroys the
// card, then drops the mirror row. Fields that belong to the CRM are local.

export type WriteDeps = {
  db: Db;
  /**
   * Administration client bound to the guard's Actor: `stalwartAs(actor)`.
   * Null for a caller without an Actor (an API token): CRM-only fields still
   * work, everything that reaches Stalwart answers 403.
   */
  admin: () => StalwartAdminClient | null;
  /** Name recorded in the audit log. */
  actor: string | null;
  /**
   * Sets the shared book up when a write finds it missing. Absent when the
   * service token is not configured: the write then answers 503 as before.
   */
  initBook?: BookInit;
  now?: () => Date;
};

/** A Stalwart failure, typed: `code` tells the client which kind (unreachable, set_rejected, ...). */
export class StalwartWriteError extends HttpError {
  readonly code: AdminErrorCode;
  constructor(statusCode: number, message: string, code: AdminErrorCode) {
    super(statusCode, message);
    this.name = "StalwartWriteError";
    this.code = code;
  }
}

export function typed(error: unknown): never {
  if (error instanceof HttpError) throw error;
  const { code, httpStatus, message } = toAdminErrorEnvelope(error).error;
  if (code === "unknown") throw error; // logged by the error handler: 500
  throw new StalwartWriteError(
    httpStatus,
    httpStatus === 422 ? message : `Stalwart is unavailable (${code}).`,
    code,
  );
}

export function needAdmin(deps: WriteDeps): StalwartAdminClient {
  let admin: StalwartAdminClient | null;
  try {
    admin = deps.admin();
  } catch (error) {
    return typed(error); // the administration client is not configured
  }
  if (!admin) {
    throw new HttpError(
      403,
      "Changing contact details needs a signed-in session.",
    );
  }
  return admin;
}

/**
 * Where cards go: the shared book, once the migration of C4 has run. A book
 * that is not there yet is prepared on the spot (see `ensureBook.ts`), so the
 * first write on a fresh install works; with no way to prepare it, 503.
 */
export async function target(
  deps: WriteDeps,
  admin: StalwartAdminClient,
): Promise<{ accountId: string; bookId: string }> {
  if (!isBookReady(deps.db) && deps.initBook) {
    try {
      await deps.initBook(admin);
    } catch (error) {
      return typed(error);
    }
  }
  const book = getSharedBook(deps.db);
  if (!book?.migratedAt) {
    throw new StalwartWriteError(
      503,
      "The shared address book is not ready: contact details cannot be saved yet.",
      "not_configured",
    );
  }
  return { accountId: book.accountId, bookId: book.addressBookId };
}

/** Columns the CRM owns: everything but the Stalwart-owned and internal ones. */
const INTERNAL = ["stalwart_id", "address_book_id", "state", "synced_at"];

export function localEntity(): NamedEntity {
  const entity = entityOf("contacts");
  const columns: Entity["columns"] = {};
  for (const [name, column] of Object.entries(entity.columns)) {
    const owned =
      (STALWART_FIELDS as readonly string[]).includes(name) ||
      INTERNAL.includes(name);
    columns[name] = owned
      ? { ...column, readOnly: true }
      : { ...column, required: false };
  }
  return { ...entity, readOnly: false, columns };
}

const bookIds = (card: ContactCard): string[] =>
  Object.keys((card.addressBookIds as Record<string, unknown>) ?? {});

/** Read the card back and refresh the mirror row from it. Returns the row id. */
export async function refreshMirror(
  deps: WriteDeps,
  store: ReturnType<typeof cardStore>,
  stalwartId: string,
  bookId: string,
): Promise<ContactCard> {
  const read = await store.getContacts([stalwartId]);
  const card = read.list[0];
  if (!card) {
    throw new JmapProtocolError(`Contact ${stalwartId} not found on Stalwart`);
  }
  if (!bookIds(card).includes(bookId)) {
    throw new JmapProtocolError("The card is not in the shared address book");
  }
  applyCard(
    deps.db,
    card,
    read.state,
    (deps.now?.() ?? new Date()).toISOString(),
    bookId,
  );
  return card;
}

export function applyLocal(
  db: Db,
  entity: NamedEntity,
  id: number,
  data: RecordData,
): void {
  const names = Object.keys(data);
  if (names.length === 0) return;
  db.prepare(
    `update ${quote(entity.table)} set ${names.map((n) => `${quote(n)} = ?`).join(", ")} where "id" = ?`,
  ).run(...names.map((n) => encode(entity, n, data[n])), id);
}

/** Name of the company a `company_id` points to; the card carries it as its organization. */
export function companyName(
  db: Db,
  local: RecordData,
): string | null | undefined {
  if (!("company_id" in local)) return undefined;
  const id = local["company_id"];
  if (id === null) return null;
  const row = db.prepare("select name from companies where id = ?").get(id) as
    { name: string } | undefined;
  if (!row) throw new HttpError(400, "company_id: no such company");
  return row.name;
}

function validateLocal(
  db: Db,
  entity: NamedEntity,
  partial: boolean,
  raw: Record<string, unknown>,
): RecordData {
  const data = parseBody(entity, partial, raw);
  requireKnownOwner(db, data);
  requireKnownOrganization(db, data);
  if (data["custom_data"] !== undefined) {
    validateCustom(db, "contacts", data["custom_data"] as RecordData);
  }
  return data;
}

const hasContent = (input: MirrorInput): boolean =>
  Boolean(input.first_name || input.last_name) ||
  (input.email_jsonb?.length ?? 0) > 0;

export async function createContact(
  deps: WriteDeps,
  body: unknown,
  currentUserId: number | null,
): Promise<RecordData> {
  const { db } = deps;
  const admin = needAdmin(deps);
  const { stalwart, local: rawLocal } = splitBody(body);
  const input = parseStalwartFields(stalwart);
  if (!hasContent(input)) {
    throw new HttpError(400, "A contact needs a name or an e-mail address");
  }
  const entity = localEntity();
  const local = validateLocal(db, entity, true, rawLocal);
  if (local["owner_id"] === undefined && currentUserId !== null) {
    local["owner_id"] = currentUserId;
  }
  // A new contact is seen now unless the caller says otherwise.
  const seen = (deps.now?.() ?? new Date()).toISOString();
  local["first_seen"] ??= seen;
  const org = companyName(db, local);
  if (org !== undefined) input.companyName = org;

  const { accountId, bookId } = await target(deps, admin);
  const store = cardStore(admin, accountId);
  let stalwartId: string;
  try {
    const result = throwOnSetFailures(
      await store.setContacts({
        create: { new: newContactCard(input, bookId) },
      }),
    );
    const id = result.created["new"]?.["id"];
    if (typeof id !== "string") {
      throw new JmapProtocolError("Stalwart did not return the new card id");
    }
    stalwartId = id;
    await refreshMirror(deps, store, id, bookId);
  } catch (error) {
    return typed(error);
  }
  try {
    return db.transaction(() => {
      const row = db
        .prepare("select id from contact_refs where stalwart_id = ?")
        .get(stalwartId) as { id: number };
      applyLocal(db, entity, row.id, local);
      const record = fetchRow(db, entityOf("contacts"), row.id) as RecordData;
      writeAudit(db, {
        actor: deps.actor,
        action: "create",
        entity: "contacts",
        recordId: row.id,
        after: record,
      });
      return record;
    })();
  } catch (error) {
    return translate(error);
  }
}

export async function updateContact(
  deps: WriteDeps,
  id: number,
  body: unknown,
): Promise<RecordData> {
  const { db, actor } = deps;
  const { stalwart, local: rawLocal } = splitBody(body);
  const entity = localEntity();
  const viaStalwart = hasStalwartFields(stalwart) || "company_id" in rawLocal;
  if (!viaStalwart) {
    // CRM-only fields: written locally, Stalwart is not involved.
    return updateRecord(db, "contacts", id, rawLocal, actor);
  }
  if (!fetchRow(db, entityOf("contacts"), id)) {
    throw new HttpError(404, "Record not found");
  }
  const admin = needAdmin(deps);
  const input = parseStalwartFields(stalwart);
  const local = validateLocal(db, entity, true, rawLocal);
  const org = companyName(db, local);
  if (org !== undefined) input.companyName = org;
  if (Object.keys(input).length === 0 && Object.keys(local).length === 0) {
    throw new HttpError(400, "No field to update");
  }

  const { accountId, bookId } = await target(deps, admin);
  // Read after `target`: preparing the book rewires `stalwart_id`.
  const before = fetchRow(db, entityOf("contacts"), id);
  if (!before) throw new HttpError(404, "Record not found");
  const store = cardStore(admin, accountId);
  const stalwartId = before["stalwart_id"] as string;
  try {
    if (Object.keys(input).length > 0) {
      await patchCard(store, stalwartId, input);
    }
    await refreshMirror(deps, store, stalwartId, bookId);
  } catch (error) {
    return typed(error);
  }
  try {
    return db.transaction(() => {
      applyLocal(db, entity, id, local);
      const after = fetchRow(db, entityOf("contacts"), id) as RecordData;
      writeAudit(db, {
        actor,
        action: "update",
        entity: "contacts",
        recordId: id,
        before,
        after,
      });
      return after;
    })();
  } catch (error) {
    return translate(error);
  }
}

/**
 * Delete a contact; with `ifUnused`, refuse with 409 while anything still
 * references it. The audit entries (the card with its notes and tasks, and
 * the notes and tasks themselves) are committed before anything is sent to
 * Stalwart: if they cannot be written, no destroy is issued. If the destroy
 * fails, a second entry says the card is still there and the mirror is kept.
 */
export async function deleteContact(
  deps: WriteDeps,
  id: number,
  { ifUnused = false }: { ifUnused?: boolean } = {},
): Promise<RecordData> {
  const { db } = deps;
  const entity = entityOf("contacts");
  if (!fetchRow(db, entity, id)) throw new HttpError(404, "Record not found");
  const admin = needAdmin(deps);
  const where = await target(deps, admin);
  // Read after `target`: preparing the book rewires `stalwart_id`.
  const before = fetchRow(db, entity, id);
  if (!before) throw new HttpError(404, "Record not found");
  const notes = db
    .prepare("select * from contact_notes where contact_id = ?")
    .all(id) as { id: number }[];
  const tasks = db
    .prepare("select * from tasks where contact_id = ?")
    .all(id) as { id: number }[];

  db.transaction(() => {
    // Checked with the audit writes, unscoped: another user's reference counts.
    if (ifUnused && isContactReferenced(db, id)) {
      throw new HttpError(409, "Contact is still in use");
    }
    for (const note of notes) {
      writeAudit(db, {
        actor: deps.actor,
        action: "delete",
        entity: "contact_notes",
        recordId: note.id,
        cause: `cascade:contacts:${id}`,
        before: note,
      });
    }
    for (const task of tasks) {
      writeAudit(db, {
        actor: deps.actor,
        action: "delete",
        entity: "tasks",
        recordId: task.id,
        cause: `cascade:contacts:${id}`,
        before: task,
      });
    }
    writeAudit(db, {
      actor: deps.actor,
      action: "delete",
      entity: "contacts",
      recordId: id,
      before: { ...before, notes, tasks },
    });
  })();

  const store = cardStore(admin, where.accountId);
  try {
    const result = await store.setContacts({
      destroy: [before["stalwart_id"] as string],
    });
    // A card that is already gone is the wanted end state.
    const failures = Object.values(result.notDestroyed).filter(
      (f) => f.kind !== "not_found",
    );
    if (failures.length > 0) throwOnSetFailures(result);
  } catch (error) {
    writeAudit(db, {
      actor: deps.actor,
      action: "update",
      entity: "contacts",
      recordId: id,
      cause: "delete-failed",
      before: { stalwart_id: before["stalwart_id"] },
    });
    return typed(error);
  }
  db.prepare("delete from contact_refs where id = ?").run(id);
  return before;
}

// Dry-run previews (the dryRun argument of the MCP write tools, see
// records/dryRun.ts). Every validation and permission check of the real write
// runs, but nothing is committed and Stalwart is never contacted: no card is
// created, patched or destroyed, no book is prepared, no audit entry is
// written. The preview of a Stalwart-bound change is the validated request,
// not the card read back.

export type ContactPreview = {
  before: RecordData | null;
  after: RecordData | null;
  note?: string;
};

export async function previewCreateContact(
  deps: WriteDeps,
  body: unknown,
  currentUserId: number | null,
): Promise<ContactPreview> {
  const { db } = deps;
  needAdmin(deps); // the same permission check as the real write
  const { stalwart, local: rawLocal } = splitBody(body);
  const input = parseStalwartFields(stalwart);
  if (!hasContent(input)) {
    throw new HttpError(400, "A contact needs a name or an e-mail address");
  }
  const entity = localEntity();
  const local = validateLocal(db, entity, true, rawLocal);
  if (local["owner_id"] === undefined && currentUserId !== null) {
    local["owner_id"] = currentUserId;
  }
  // A new contact is seen now unless the caller says otherwise.
  local["first_seen"] ??= (deps.now?.() ?? new Date()).toISOString();
  const org = companyName(db, local);
  if (org !== undefined) input.companyName = org;
  return {
    before: null,
    after: { ...input, ...local },
    note: "Dry run: Stalwart was not contacted; no card and no mirror row were created.",
  };
}

export async function previewUpdateContact(
  deps: WriteDeps,
  id: number,
  body: unknown,
): Promise<ContactPreview> {
  const { db, actor } = deps;
  const { stalwart, local: rawLocal } = splitBody(body);
  const entity = localEntity();
  const viaStalwart = hasStalwartFields(stalwart) || "company_id" in rawLocal;
  if (!viaStalwart) {
    // CRM-only fields: the real write is the local update, previewed exactly.
    const before = fetchRow(db, entityOf("contacts"), id);
    if (!before) throw new HttpError(404, "Record not found");
    const after = dryRun(db, () =>
      updateRecord(db, "contacts", id, rawLocal, actor),
    );
    return { before, after };
  }
  if (!fetchRow(db, entityOf("contacts"), id)) {
    throw new HttpError(404, "Record not found");
  }
  needAdmin(deps); // the same permission check as the real write
  const input = parseStalwartFields(stalwart);
  const local = validateLocal(db, entity, true, rawLocal);
  const org = companyName(db, local);
  if (org !== undefined) input.companyName = org;
  if (Object.keys(input).length === 0 && Object.keys(local).length === 0) {
    throw new HttpError(400, "No field to update");
  }
  const before = fetchRow(db, entityOf("contacts"), id) as RecordData;
  return {
    before,
    after: { ...before, ...local, ...input },
    note: "Dry run: Stalwart was not contacted; the card change is the validated request, not the card read back.",
  };
}

export async function previewDeleteContact(
  deps: WriteDeps,
  id: number,
  { ifUnused = false }: { ifUnused?: boolean } = {},
): Promise<ContactPreview> {
  const { db } = deps;
  const entity = entityOf("contacts");
  if (!fetchRow(db, entity, id)) throw new HttpError(404, "Record not found");
  needAdmin(deps); // the same permission check as the real write
  const before = fetchRow(db, entity, id) as RecordData;
  // Checked unscoped, like the real delete: another user's reference counts.
  if (ifUnused && isContactReferenced(db, id)) {
    throw new HttpError(409, "Contact is still in use");
  }
  const notes = db
    .prepare("select * from contact_notes where contact_id = ?")
    .all(id) as { id: number }[];
  const tasks = db
    .prepare("select * from tasks where contact_id = ?")
    .all(id) as { id: number }[];
  return {
    before: { ...before, notes, tasks },
    after: null,
    note: "Dry run: Stalwart was not contacted; no card, mirror row, note or task was deleted and no audit entry was written.",
  };
}
