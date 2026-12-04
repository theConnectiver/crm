import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import type { ContactCard, JmapClient } from "./client.ts";
import { JmapProtocolError } from "./errors.ts";
import { addressDrift, rebuildAddresses } from "../contacts/addresses.ts";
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
  /** Removals the last repair kept back because they passed the safety threshold. */
  deletionsHeld: number;
};

export type RepairResult = {
  upserted: number;
  removed: number;
  deletionsHeld: number;
};

/** A pass may remove at most this share of the mirror (and fewer than DELETION_MIN rows) unless forced. */
export const DELETION_MAX_RATIO = 0.2;
export const DELETION_MIN = 10;

/**
 * True when removing `deletions` of `mirrorCount` rows looks like a partial
 * read of Stalwart rather than real deletions: the list came back empty, or
 * the removals exceed 20 % of the mirror and are at least 10 rows.
 */
export function deletionsExceedThreshold(
  mirrorCount: number,
  deletions: number,
  stalwartListEmpty: boolean,
): boolean {
  if (deletions === 0) return false;
  if (stalwartListEmpty && mirrorCount > 0) return true;
  return (
    deletions >= DELETION_MIN && deletions > mirrorCount * DELETION_MAX_RATIO
  );
}

export const mirrorSize = (db: Db): number =>
  (db.prepare("select count(*) as n from contact_refs").get() as { n: number })
    .n;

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
  addressBookId: string | null = null,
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
  const write = db.transaction(() => {
    db.prepare(
      `insert into contact_refs (stalwart_id, state, ${COLUMNS.join(", ")}, company_id, synced_at, address_book_id)
     values (@stalwart_id, @state, ${COLUMNS.map((c) => `@${c}`).join(", ")}, @company_id, @synced_at, @address_book_id)
     on conflict (stalwart_id) do update set
       state = excluded.state,
       address_book_id = excluded.address_book_id,
       ${COLUMNS.map((c) => `${c} = excluded.${c}`).join(", ")},
       company_id = coalesce(excluded.company_id, company_id),
       synced_at = excluded.synced_at`,
    ).run({
      stalwart_id: card.id,
      state,
      ...values,
      company_id: companyId,
      synced_at: syncedAt,
      address_book_id: addressBookId,
    });
    const row = db
      .prepare("select id from contact_refs where stalwart_id = ?")
      .get(card.id) as { id: number };
    rebuildAddresses(db, row.id, values.email_jsonb);
  });
  write();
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
  const drift = addressDrift(db);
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
    deletionsHeld: 0,
  };
  for (const card of cards) {
    const row = byId.get(card.id);
    if (!row) {
      report.missingInMirror.push(card.id);
      continue;
    }
    const want = valuesOf(card);
    const fields: string[] = COLUMNS.filter(
      (c) => canon(c, row[c]) !== canon(c, want[c]),
    );
    if (drift.has(row.id)) fields.push("contact_addresses");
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
  options: { force?: boolean; addressBookId?: string | null } = {},
): RepairResult {
  const redo = new Set([
    ...report.missingInMirror,
    ...report.mismatched.map((m) => m.stalwartId),
  ]);
  const held =
    !options.force &&
    deletionsExceedThreshold(
      report.mirrorCount,
      report.orphansInMirror.length,
      report.stalwartCount === 0,
    );
  return db.transaction(() => {
    let upserted = 0;
    for (const card of cards) {
      if (!redo.has(card.id)) continue;
      applyCard(db, card, state, syncedAt, options.addressBookId ?? null);
      upserted++;
    }
    let removed = 0;
    if (!held) {
      for (const o of report.orphansInMirror) {
        if (removeContact(db, o.stalwartId)) removed++;
      }
    }
    return {
      upserted,
      removed,
      deletionsHeld: held ? report.orphansInMirror.length : 0,
    };
  })();
}

/**
 * Read every card. The state is read first, so a change made while the list is
 * being read is replayed by the next `/changes` instead of being missed.
 * A partial read throws: the caller has changed nothing yet, so the pass fails
 * and the mirror stays as it was. Cards that vanish between the id query and
 * the read (`notFound`) are real deletions and are left out. With an address
 * book id, only the cards of that book are read (the shared book, ADR-012).
 */
export async function fetchAllCards(
  client: JmapClient,
  /** Only the cards of this address book; all cards when null. */
  addressBookId: string | null = null,
): Promise<{ state: string; cards: ContactCard[] }> {
  // Throws when the contacts capability or the account is missing.
  await client.getSession();
  const books = await client.getAddressBooks();
  if (books.list.length === 0) {
    throw new JmapProtocolError("Stalwart returned no address book");
  }
  const head = await client.invoke("ContactCard/get", {
    ids: [],
    properties: ["id"],
  });
  const state = typeof head.state === "string" ? head.state : "";
  const { ids, total } = await client.queryAllContactIds(
    addressBookId === null ? {} : { filter: { inAddressBook: addressBookId } },
  );
  if (total !== ids.length) {
    throw new JmapProtocolError(
      `Incomplete contact list: ${ids.length} ids read, ${total} expected`,
    );
  }
  const { list, notFound } = await client.getContacts(ids);
  if (list.length + notFound.length !== ids.length) {
    throw new JmapProtocolError(
      `Incomplete card read: ${list.length} cards and ${notFound.length} not found for ${ids.length} ids`,
    );
  }
  return { state, cards: list };
}
