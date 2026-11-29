import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import type { ContactCard, JmapClient } from "./client.ts";
import { toMirror } from "./mapping.ts";

// Mirror rows <-> Stalwart cards: write a card into `contact_refs`, remove a
// contact Stalwart no longer has, compare the whole mirror with the card list
// and repair the differences. Stalwart wins for every mapped column.

const COLUMNS = [
  "first_name",
  "last_name",
  "title",
  "background",
  "linkedin_url",
  "avatar",
  "email_jsonb",
  "phone_jsonb",
] as const;
type Column = (typeof COLUMNS)[number];
type Values = Record<Column, string | null>;

const LIST_COLUMNS: ReadonlySet<Column> = new Set([
  "email_jsonb",
  "phone_jsonb",
]);

export type DriftReport = {
  checkedAt: string;
  stalwartCount: number;
  mirrorCount: number;
  /** On Stalwart, absent from the mirror. */
  missingInMirror: string[];
  /** In the mirror, no longer on Stalwart. */
  orphansInMirror: { stalwartId: string; contactId: number }[];
  /** Present on both sides with different mapped values (names only, never values). */
  mismatched: { stalwartId: string; contactId: number; fields: string[] }[];
};

export type RepairResult = { upserted: number; removed: number };

export const isClean = (r: DriftReport): boolean =>
  r.missingInMirror.length === 0 &&
  r.orphansInMirror.length === 0 &&
  r.mismatched.length === 0;

function valuesOf(card: ContactCard): Values {
  const v = toMirror(card);
  return {
    first_name: v.first_name,
    last_name: v.last_name,
    title: v.title,
    background: v.background,
    linkedin_url: v.linkedin_url,
    avatar: v.avatar ? JSON.stringify(v.avatar) : null,
    email_jsonb: JSON.stringify(v.email_jsonb),
    phone_jsonb: JSON.stringify(v.phone_jsonb),
  };
}

/** One form per value, so key order or an empty list never reads as drift. */
function canon(column: Column, value: string | null): string | null {
  if (value === null) return LIST_COLUMNS.has(column) ? "[]" : null;
  if (column !== "avatar" && !LIST_COLUMNS.has(column)) return value;
  try {
    return JSON.stringify(JSON.parse(value));
  } catch {
    return value;
  }
}

/** Insert or update the mirror row of a card. CRM-only columns are never touched. */
export function applyCard(
  db: Db,
  card: ContactCard,
  state: string,
  syncedAt: string,
): void {
  const values = valuesOf(card);
  const company = toMirror(card).companyName;
  // The organization name picks the company; no match leaves the link alone.
  const companyId = company
    ? ((
        db
          .prepare(
            "select id from companies where name = ? collate nocase order by id limit 1",
          )
          .get(company) as { id: number } | undefined
      )?.id ?? null)
    : null;
  db.prepare(
    `insert into contact_refs (stalwart_id, state, ${COLUMNS.join(", ")}, company_id, synced_at)
     values (@stalwart_id, @state, ${COLUMNS.map((c) => `@${c}`).join(", ")}, @company_id, @synced_at)
     on conflict (stalwart_id) do update set
       state = excluded.state,
       ${COLUMNS.map((c) => `${c} = excluded.${c}`).join(", ")},
       company_id = coalesce(excluded.company_id, company_id),
       synced_at = excluded.synced_at`,
  ).run({
    stalwart_id: card.id,
    state,
    ...values,
    company_id: companyId,
    synced_at: syncedAt,
  });
}

/**
 * Remove the mirror row of a contact Stalwart destroyed. The notes and tasks
 * go with it (foreign key cascade), so the audit entry keeps a snapshot of the
 * row and of both lists. No row, nothing to do.
 */
export function removeContact(db: Db, stalwartId: string): boolean {
  const row = db
    .prepare("select * from contact_refs where stalwart_id = ?")
    .get(stalwartId) as ({ id: number } & Record<string, unknown>) | undefined;
  if (!row) return false;
  const notes = db
    .prepare("select * from contact_notes where contact_id = ?")
    .all(row.id);
  const tasks = db
    .prepare("select * from tasks where contact_id = ?")
    .all(row.id);
  writeAudit(db, {
    actor: null,
    action: "delete",
    entity: "contacts",
    recordId: row.id,
    cause: "stalwart-sync",
    before: { ...row, notes, tasks },
  });
  db.prepare("delete from contact_refs where id = ?").run(row.id);
  return true;
}

/** Compare the whole mirror with the full list of cards. Reads only. */
export function compareMirror(
  db: Db,
  cards: readonly ContactCard[],
  checkedAt: string,
): DriftReport {
  const rows = db
    .prepare(
      `select id, stalwart_id, ${COLUMNS.join(", ")} from contact_refs order by id`,
    )
    .all() as ({ id: number; stalwart_id: string } & Values)[];
  const byId = new Map(rows.map((r) => [r.stalwart_id, r]));
  const onStalwart = new Set(cards.map((c) => c.id));
  const report: DriftReport = {
    checkedAt,
    stalwartCount: cards.length,
    mirrorCount: rows.length,
    missingInMirror: [],
    orphansInMirror: rows
      .filter((r) => !onStalwart.has(r.stalwart_id))
      .map((r) => ({ stalwartId: r.stalwart_id, contactId: r.id })),
    mismatched: [],
  };
  for (const card of cards) {
    const row = byId.get(card.id);
    if (!row) {
      report.missingInMirror.push(card.id);
      continue;
    }
    const want = valuesOf(card);
    const fields = COLUMNS.filter(
      (c) => canon(c, row[c]) !== canon(c, want[c]),
    );
    if (fields.length > 0) {
      report.mismatched.push({
        stalwartId: card.id,
        contactId: row.id,
        fields,
      });
    }
  }
  return report;
}

/** Bring the mirror to the card list: add, rewrite and remove what the report names. */
export function repairMirror(
  db: Db,
  cards: readonly ContactCard[],
  report: DriftReport,
  state: string,
  syncedAt: string,
): RepairResult {
  const redo = new Set([
    ...report.missingInMirror,
    ...report.mismatched.map((m) => m.stalwartId),
  ]);
  return db.transaction(() => {
    let upserted = 0;
    for (const card of cards) {
      if (!redo.has(card.id)) continue;
      applyCard(db, card, state, syncedAt);
      upserted++;
    }
    let removed = 0;
    for (const o of report.orphansInMirror) {
      if (removeContact(db, o.stalwartId)) removed++;
    }
    return { upserted, removed };
  })();
}

/**
 * Read every card. The state is read first, so a change made while the list is
 * being read is replayed by the next `/changes` instead of being missed.
 */
export async function fetchAllCards(
  client: JmapClient,
): Promise<{ state: string; cards: ContactCard[] }> {
  const head = await client.invoke("ContactCard/get", {
    ids: [],
    properties: ["id"],
  });
  const state = typeof head.state === "string" ? head.state : "";
  const { ids } = await client.queryAllContactIds();
  const { list } = await client.getContacts(ids);
  return { state, cards: list };
}
