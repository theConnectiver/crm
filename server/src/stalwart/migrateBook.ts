import { createHash } from "node:crypto";
import { writeAudit } from "../audit.ts";
import {
  BOOK_MIGRATION_LOCK,
  releaseLock,
  tryAcquireLock,
} from "../db/lock.ts";
import type { Db } from "../db/open.ts";
import type { StalwartAdminClient } from "./admin/index.ts";
import {
  throwOnSetFailures,
  type ContactCard,
  type JmapClient,
} from "./client.ts";
import { JmapProtocolError } from "./errors.ts";
import { fetchAllCards } from "./reconcile.ts";
import { ensureSharedBook, getSharedBook } from "./sharedBook.ts";

// One-time move of the CRM contacts from the service account's own address
// book to the shared book (ADR-012): copy the cards, rewire `contact_refs`
// (`stalwart_id` and `address_book_id`), keep every note, task and deal. The
// old cards stay where they are: they are the way back. No contact is merged:
// contacts sharing an e-mail address are only listed for a human decision.
// A rerun finds the copies by their `uid` and creates nothing twice; once the
// migration is complete a rerun does nothing at all. While it runs it holds
// the `book-migration` lock, and the sync pass skips its turn.

const CREATE_CHUNK = 100;
const AUDIT_ENTITY = "contact_book";

export type MigrationReport = {
  status: "dry-run" | "migrated" | "already-migrated";
  /** Cards in the account's own book. */
  sourceCards: number;
  /** Cards the run creates (or created) in the shared book. */
  toCopy: number;
  /** Cards already in the shared book from an interrupted earlier run. */
  alreadyCopied: number;
  /** Mirror rows rewired to a card of the shared book. */
  toRewire: number;
  /**
   * Groups of mirror row ids that share the same first e-mail address (case
   * ignored). Listed for a human decision; the migration merges nothing.
   */
  mergeCandidates: number[][];
  /** Mirror rows whose card is not in the source book; left as they are. */
  unmatchedRows: number;
  /** Ids of those rows. */
  unmatchedRowIds: number[];
};

/** `--apply` found mirror rows without a card in the source book and was not told to go on. */
export class UnmatchedRowsError extends Error {
  readonly ids: number[];
  constructor(ids: number[]) {
    super(
      `${ids.length} mirror row(s) have no card in the source book (ids: ${ids.join(", ")}). Nothing was changed. Pass --allow-unmatched to go on.`,
    );
    this.name = "UnmatchedRowsError";
    this.ids = ids;
  }
}

/** Another migration, or a run that did not finish and whose lock has not expired, is in progress. */
export class MigrationLockedError extends Error {
  constructor() {
    super("The book migration lock is held: another run is in progress.");
    this.name = "MigrationLockedError";
  }
}

type Row = { id: number; stalwart_id: string; email_jsonb: string | null };

const EMPTY: MigrationReport = {
  status: "already-migrated",
  sourceCards: 0,
  toCopy: 0,
  alreadyCopied: 0,
  toRewire: 0,
  mergeCandidates: [],
  unmatchedRows: 0,
  unmatchedRowIds: [],
};

/**
 * Same source card, same uid: the key that tells a copy from a new card. The
 * value is shaped like a UUID but derived from a SHA-1 of the source card id;
 * it is not an RFC 4122 version 5 UUID (no namespace) and must not be read as one.
 */
export function copyUid(sourceId: string): string {
  const h = createHash("sha1").update(`crm-book:${sourceId}`).digest("hex");
  return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const emailKey = (row: Row): string | null => {
  try {
    const list = JSON.parse(row.email_jsonb ?? "[]") as { email?: unknown }[];
    const first = list.find((e) => typeof e.email === "string" && e.email);
    return first ? String(first.email).trim().toLowerCase() : null;
  } catch {
    return null;
  }
};

type Plan = {
  report: Omit<MigrationReport, "status">;
  /** Source cards to copy. */
  copy: ContactCard[];
  /** Mirror row id -> source card id, for rows to rewire. */
  rewire: Map<number, string>;
  rows: Row[];
};

function plan(
  db: Db,
  source: readonly ContactCard[],
  target: readonly ContactCard[],
): Plan {
  const rows = db
    .prepare(
      "select id, stalwart_id, email_jsonb from contact_refs where address_book_id is null order by id",
    )
    .all() as Row[];
  const sourceIds = new Set(source.map((c) => c.id));
  const matched = rows.filter((r) => sourceIds.has(r.stalwart_id));
  const byEmail = new Map<string, number[]>();
  for (const row of matched) {
    const key = emailKey(row);
    if (key === null) continue;
    byEmail.set(key, [...(byEmail.get(key) ?? []), row.id]);
  }
  const mergeCandidates = [...byEmail.values()].filter((ids) => ids.length > 1);
  const rewire = new Map(matched.map((r) => [r.id, r.stalwart_id] as const));
  const inTarget = new Set(target.map((c) => c.uid));
  const missing = source.filter((c) => !inTarget.has(copyUid(c.id)));
  const unmatched = rows.filter((r) => !sourceIds.has(r.stalwart_id));
  return {
    report: {
      sourceCards: source.length,
      toCopy: missing.length,
      alreadyCopied: source.length - missing.length,
      toRewire: rewire.size,
      mergeCandidates,
      unmatchedRows: unmatched.length,
      unmatchedRowIds: unmatched.map((r) => r.id),
    },
    copy: missing,
    rewire,
    rows,
  };
}

function cardCopy(card: ContactCard, bookId: string): Record<string, unknown> {
  const { id: _id, addressBookIds: _books, ...rest } = card;
  return { ...rest, uid: copyUid(card.id), addressBookIds: { [bookId]: true } };
}

async function sourceBookCards(client: JmapClient) {
  const books = await client.getAddressBooks();
  const source = books.list.find((b) => b.isDefault === true) ?? books.list[0];
  if (!source) throw new JmapProtocolError("Stalwart returned no address book");
  return { id: source.id, ...(await fetchAllCards(client, source.id)) };
}

/**
 * Run the migration, or only count what it would do (`dryRun`: nothing is
 * written on Stalwart or in the database). A real run takes the
 * `book-migration` lock (the sync pass skips its turn while it is held) and
 * refuses to start when some mirror rows have no card, unless `allowUnmatched`.
 */
export async function migrateToSharedBook(options: {
  db: Db;
  /** The service-account client: reads cards, creates the copies. */
  client: JmapClient;
  /** Administration client: creates the book. */
  admin: StalwartAdminClient;
  dryRun: boolean;
  /** Go on although some mirror rows have no card in the source book. */
  allowUnmatched?: boolean;
  now?: () => Date;
}): Promise<MigrationReport> {
  const { db, client, admin, dryRun } = options;
  const now = options.now ?? (() => new Date());
  if (getSharedBook(db)?.migratedAt) return { ...EMPTY };

  const accountId = (await client.getSession()).accountId;
  const source = await sourceBookCards(client);
  const known = getSharedBook(db);
  const readTarget = async (bookId: string) =>
    (await fetchAllCards(client, bookId)).cards;

  if (dryRun) {
    const target = known ? await readTarget(known.addressBookId) : [];
    return { status: "dry-run", ...plan(db, source.cards, target).report };
  }

  const unmatched = plan(db, source.cards, []).report.unmatchedRowIds;
  if (unmatched.length > 0 && !options.allowUnmatched) {
    throw new UnmatchedRowsError(unmatched);
  }
  if (!tryAcquireLock(db, BOOK_MIGRATION_LOCK, now())) {
    throw new MigrationLockedError();
  }
  try {
    return await apply();
  } finally {
    releaseLock(db, BOOK_MIGRATION_LOCK);
  }

  async function apply(): Promise<MigrationReport> {
    const { book } = await ensureSharedBook({ db, admin, accountId, now });
    const target = await readTarget(book.addressBookId);
    const p = plan(db, source.cards, target);

    // Audit first: the plan and the old ids, before anything is copied or rewired.
    writeAudit(db, {
      actor: "operator",
      action: "update",
      entity: AUDIT_ENTITY,
      recordId: 0,
      cause: "book-migration:start",
      before: {
        sourceBookId: source.id,
        rows: p.rows.map((r) => ({ id: r.id, stalwartId: r.stalwart_id })),
      },
      after: { bookId: book.addressBookId, ...p.report },
    });

    for (let i = 0; i < p.copy.length; i += CREATE_CHUNK) {
      const chunk = p.copy.slice(i, i + CREATE_CHUNK);
      throwOnSetFailures(
        await client.setContacts({
          create: Object.fromEntries(
            chunk.map((c) => [c.id, cardCopy(c, book.addressBookId)]),
          ),
        }),
      );
    }

    // Ids of the copies, read back by uid: right after a create and after a rerun alike.
    const copies = new Map(
      (await readTarget(book.addressBookId)).map((c) => [c.uid, c.id]),
    );
    const newId = (sourceId: string) => {
      const id = copies.get(copyUid(sourceId));
      if (typeof id !== "string") {
        throw new JmapProtocolError(`Copy of card ${sourceId} not found`);
      }
      return id;
    };
    const rewired = [...p.rewire].map(
      ([rowId, sourceId]) => [rowId, sourceId, newId(sourceId)] as const,
    );

    db.transaction(() => {
      const at = now().toISOString();
      writeAudit(db, {
        actor: "operator",
        action: "update",
        entity: AUDIT_ENTITY,
        recordId: 0,
        cause: "book-migration:rewire",
        before: rewired.map(([id, oldId]) => ({ id, stalwartId: oldId })),
        after: rewired.map(([id, , to]) => ({ id, stalwartId: to })),
      });
      const rewire = db.prepare(
        "update contact_refs set stalwart_id = ?, address_book_id = ?, synced_at = ? where id = ?",
      );
      for (const [rowId, , to] of rewired) {
        rewire.run(to, book.addressBookId, at, rowId);
      }
      db.prepare("update shared_book set migrated_at = ? where id = 1").run(at);
      // The state belongs to the old book's view: start over with a full read.
      db.prepare("update sync_state set state_token = null where id = 1").run();
    })();
    return { status: "migrated", ...p.report };
  }
}
