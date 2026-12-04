import { z } from "zod";
import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import { entityOf } from "../records/entities.ts";
import { fetchRow, translate, type RecordData } from "../records/service.ts";
import { throwOnSetFailures } from "../stalwart/client.ts";
import type { MirrorInput } from "../stalwart/mapping.ts";
import { updateContact as patchCard } from "../stalwart/update.ts";
import { moveAddresses } from "./addresses.ts";
import { cardStore } from "./bookCards.ts";
import {
  applyLocal,
  companyName,
  localEntity,
  needAdmin,
  refreshMirror,
  target,
  typed,
  type WriteDeps,
} from "./writeThrough.ts";

// Contact merge (ADR-004 write-through, same order as a delete). The winner
// keeps its values and takes what it lacks from the loser: e-mails and phones
// are added, empty fields are filled, tags are joined. The loser's notes,
// tasks, deals and appointments move to the winner, then the loser is deleted.
//
// Order, so that a failure never loses data:
//  1. the winner's card is updated on Stalwart (it only adds), mirror refreshed;
//  2. one SQLite transaction moves everything and writes the audit entries
//     (the loser's snapshot included): all or nothing;
//  3. the loser's card is destroyed on Stalwart (audit is already committed);
//  4. the loser's row is dropped, after moving again whatever arrived since.
// A failure at 3 leaves a loser with nothing left in it and the merge can be
// asked again; it is never half-applied.

export const mergeBody = z.strictObject({
  loser_id: z.number().int().min(1),
  winner_id: z.number().int().min(1),
});

const isEmpty = (value: unknown): boolean =>
  value === null || value === undefined || value === "";

function unionBy<T>(first: T[], second: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of [...first, ...second]) {
    const k = key(item);
    if (k === "" || seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

const list = <T>(value: unknown): T[] =>
  Array.isArray(value) ? (value as T[]) : [];

type Email = { email: string; type: string };
type Phone = { number: string; type: string };

/** What the winner's card must become on Stalwart: only the fields that change. */
function cardInput(winner: RecordData, loser: RecordData): MirrorInput {
  const input: MirrorInput = {};
  for (const name of [
    "first_name",
    "last_name",
    "title",
    "background",
    "linkedin_url",
  ] as const) {
    if (isEmpty(winner[name]) && !isEmpty(loser[name])) {
      input[name] = loser[name] as string;
    }
  }
  const avatar = winner["avatar"] as { src?: string } | null;
  if (!avatar?.src && loser["avatar"]) {
    input.avatar = loser["avatar"] as { src: string };
  }
  const own = list<Email>(winner["email_jsonb"]);
  const emails = unionBy(
    [...own, ...list<Email>(loser["email_jsonb"])],
    [],
    (e) =>
      String(e.email ?? "")
        .trim()
        .toLowerCase(),
  );
  if (emails.length > own.length) {
    input.email_jsonb = emails.map((e) => ({
      email: e.email,
      type: (e.type as "Work" | "Home" | "Other") ?? "Other",
    }));
  }
  const ownPhones = list<Phone>(winner["phone_jsonb"]);
  const phones = unionBy(
    [...ownPhones, ...list<Phone>(loser["phone_jsonb"])],
    [],
    (p) => String(p.number ?? "").trim(),
  );
  if (phones.length > ownPhones.length) {
    input.phone_jsonb = phones.map((p) => ({
      number: p.number,
      type: (p.type as "Work" | "Home" | "Other") ?? "Other",
    }));
  }
  return input;
}

/** CRM-only fields of the winner after the merge: only the ones that change. */
function localInput(winner: RecordData, loser: RecordData): RecordData {
  const out: RecordData = {};
  for (const name of [
    "gender",
    "has_newsletter",
    "status",
    "sales_id",
    "owner_id",
    "organization_id",
    "company_id",
  ]) {
    if (isEmpty(winner[name]) && !isEmpty(loser[name])) out[name] = loser[name];
  }
  // First seen: the earlier date. Last seen: the later one.
  const first = [winner["first_seen"], loser["first_seen"]]
    .filter((v): v is string => typeof v === "string" && v !== "")
    .sort()[0];
  if (first !== undefined && first !== winner["first_seen"]) {
    out["first_seen"] = first;
  }
  const last = [winner["last_seen"], loser["last_seen"]]
    .filter((v): v is string => typeof v === "string" && v !== "")
    .sort()
    .at(-1);
  if (last !== undefined && last !== winner["last_seen"]) {
    out["last_seen"] = last;
  }
  const tags = unionBy(
    [...list<number>(winner["tags"]), ...list<number>(loser["tags"])],
    [],
    String,
  );
  if (tags.length > list<number>(winner["tags"]).length) out["tags"] = tags;
  const custom = {
    ...((loser["custom_data"] as object | null) ?? {}),
    ...((winner["custom_data"] as object | null) ?? {}),
  };
  if (
    Object.keys(custom).length >
    Object.keys((winner["custom_data"] as object | null) ?? {}).length
  ) {
    out["custom_data"] = custom;
  }
  return out;
}

/** Move what belongs to the loser to the winner, audited. */
function moveChildren(
  db: Db,
  deps: WriteDeps,
  loserId: number,
  winnerId: number,
): void {
  const cause = `merge:contacts:${loserId}->${winnerId}`;
  for (const [table, entity] of [
    ["contact_notes", "contact_notes"],
    ["tasks", "tasks"],
  ] as const) {
    const rows = db
      .prepare(`select * from ${table} where contact_id = ?`)
      .all(loserId) as { id: number }[];
    for (const row of rows) {
      writeAudit(db, {
        actor: deps.actor,
        action: "update",
        entity,
        recordId: row.id,
        cause,
        before: { contact_id: loserId },
        after: { contact_id: winnerId },
      });
    }
    db.prepare(`update ${table} set contact_id = ? where contact_id = ?`).run(
      winnerId,
      loserId,
    );
  }
  const appointments = db
    .prepare("select uid from appointments where contact_id = ?")
    .all(loserId) as { uid: string }[];
  if (appointments.length > 0) {
    // Appointments are keyed by a text uid: one entry for the whole move.
    writeAudit(db, {
      actor: deps.actor,
      action: "update",
      entity: "appointments",
      recordId: loserId,
      cause,
      before: { contact_id: loserId, uids: appointments.map((r) => r.uid) },
      after: { contact_id: winnerId },
    });
  }
  db.prepare("update appointments set contact_id = ? where contact_id = ?").run(
    winnerId,
    loserId,
  );
  const deals = db
    .prepare(
      `select d.id, d.contact_ids from deals d
       where exists (select 1 from json_each(d.contact_ids) j where j.value = ?)`,
    )
    .all(loserId) as { id: number; contact_ids: string }[];
  for (const deal of deals) {
    const before = JSON.parse(deal.contact_ids) as number[];
    const after = [
      ...new Set(before.map((id) => (id === loserId ? winnerId : id))),
    ];
    writeAudit(db, {
      actor: deps.actor,
      action: "update",
      entity: "deals",
      recordId: deal.id,
      cause,
      before: { contact_ids: before },
      after: { contact_ids: after },
    });
    db.prepare(
      `update deals set contact_ids = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') where id = ?`,
    ).run(JSON.stringify(after), deal.id);
  }
}

// In-process lock on the ids of the merges in flight. Two crossed merges
// (A->B and B->A) would each destroy the other's card; the second one is
// refused with a 409 and can be asked again once the first is over.
const merging = new Set<number>();

export async function mergeContacts(
  deps: WriteDeps,
  body: unknown,
): Promise<RecordData> {
  const parsed = mergeBody.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(
      400,
      parsed.error.issues
        .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
        .join("; "),
    );
  }
  const { loser_id: loserId, winner_id: winnerId } = parsed.data;
  if (loserId === winnerId) {
    throw new HttpError(400, "loser_id and winner_id must differ");
  }
  if (merging.has(loserId) || merging.has(winnerId)) {
    throw new HttpError(
      409,
      "Une fusion est déjà en cours sur l'une de ces fiches. Réessayez dans un instant.",
    );
  }
  merging.add(loserId);
  merging.add(winnerId);
  try {
    return await runMerge(deps, loserId, winnerId);
  } finally {
    merging.delete(loserId);
    merging.delete(winnerId);
  }
}

async function runMerge(
  deps: WriteDeps,
  loserId: number,
  winnerId: number,
): Promise<RecordData> {
  const { db } = deps;
  const entity = entityOf("contacts");
  for (const id of [loserId, winnerId]) {
    if (!fetchRow(db, entity, id)) throw new HttpError(404, "Record not found");
  }
  const admin = needAdmin(deps);
  const { accountId, bookId } = await target(deps, admin);
  // Read after `target`: preparing the book rewires `stalwart_id`.
  const winnerBefore = fetchRow(db, entity, winnerId);
  const loserBefore = fetchRow(db, entity, loserId);
  if (!winnerBefore || !loserBefore)
    throw new HttpError(404, "Record not found");

  const input = cardInput(winnerBefore, loserBefore);
  const local = localInput(winnerBefore, loserBefore);
  const org = companyName(db, local);
  if (org !== undefined) input.companyName = org;
  const store = cardStore(admin, accountId);

  // 1. The winner's card gets what it lacks. Nothing is lost if this fails.
  try {
    if (Object.keys(input).length > 0) {
      await patchCard(store, winnerBefore["stalwart_id"] as string, input);
      await refreshMirror(
        deps,
        store,
        winnerBefore["stalwart_id"] as string,
        bookId,
      );
    }
  } catch (error) {
    return typed(error);
  }

  // 2. Everything moves in one transaction, with the audit entries.
  const localEnt = localEntity();
  try {
    db.transaction(() => {
      const winnerNow = fetchRow(db, entity, winnerId) as RecordData;
      const loserNow = fetchRow(db, entity, loserId) as RecordData;
      moveChildren(db, deps, loserId, winnerId);
      moveAddresses(db, loserId, winnerId);
      applyLocal(db, localEnt, winnerId, local);
      const winnerAfter = fetchRow(db, entity, winnerId) as RecordData;
      writeAudit(db, {
        actor: deps.actor,
        action: "update",
        entity: "contacts",
        recordId: winnerId,
        cause: `merge:contacts:${loserId}->${winnerId}`,
        before: winnerNow,
        after: winnerAfter,
      });
      writeAudit(db, {
        actor: deps.actor,
        action: "delete",
        entity: "contacts",
        recordId: loserId,
        cause: `merge:contacts:${loserId}->${winnerId}`,
        before: loserNow,
      });
    })();
  } catch (error) {
    return translate(error);
  }

  // 3. The loser's card goes. A card that is already gone is the wanted end state.
  try {
    const result = await store.setContacts({
      destroy: [loserBefore["stalwart_id"] as string],
    });
    const failures = Object.values(result.notDestroyed).filter(
      (f) => f.kind !== "not_found",
    );
    if (failures.length > 0) throwOnSetFailures(result);
  } catch (error) {
    writeAudit(db, {
      actor: deps.actor,
      action: "update",
      entity: "contacts",
      recordId: loserId,
      cause: "merge-failed",
      before: { stalwart_id: loserBefore["stalwart_id"] },
    });
    return typed(error);
  }

  // 4. Drop the loser's row; whatever reached it since step 2 moves first.
  try {
    db.transaction(() => {
      moveChildren(db, deps, loserId, winnerId);
      db.prepare("delete from contact_refs where id = ?").run(loserId);
    })();
  } catch (error) {
    return translate(error);
  }
  return fetchRow(db, entity, winnerId) as RecordData;
}
