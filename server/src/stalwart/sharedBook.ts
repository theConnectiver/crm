import type { Db } from "../db/open.ts";
import { parseSetFailures } from "./client.ts";
import type { JsonObject, SetResult } from "./client.ts";
import { JmapProtocolError, JmapSetError } from "./errors.ts";
import type { StalwartAdminClient } from "./admin/index.ts";

// The shared address book (ADR-012): one Stalwart book in the service account,
// created with the administration key and shared with user accounts through
// `shareWith`. Method proven in the V1 spike, section B(d).

export const SHARED_BOOK_NAME = "CRM contacts";

/** Rights given to a user account: read and write, no delete, no share (as in V1 B(d)). */
export const DEFAULT_RIGHTS = Object.freeze({
  mayRead: true,
  mayWrite: true,
  mayDelete: false,
  mayShare: false,
});
export type BookRights = {
  mayRead: boolean;
  mayWrite: boolean;
  mayDelete: boolean;
  mayShare: boolean;
};

export type SharedBook = {
  addressBookId: string;
  accountId: string;
  name: string;
  /** Null until the cards were copied; the sync and the write-through wait for it. */
  migratedAt: string | null;
};

type Row = {
  address_book_id: string;
  account_id: string;
  name: string;
  migrated_at: string | null;
};

export function getSharedBook(db: Db): SharedBook | null {
  const row = db.prepare("select * from shared_book where id = 1").get() as
    Row | undefined;
  return row
    ? {
        addressBookId: row.address_book_id,
        accountId: row.account_id,
        name: row.name,
        migratedAt: row.migrated_at,
      }
    : null;
}

/**
 * The book id the sync and the write-through use, or null while the contacts
 * still come from the account's own book. C3 creates cards with this id.
 */
export function activeSharedBookId(db: Db): string | null {
  const book = getSharedBook(db);
  return book?.migratedAt ? book.addressBookId : null;
}

const asSet = (answer: JsonObject): SetResult => {
  const failures = {
    notCreated: parseSetFailures(answer.notCreated),
    notUpdated: parseSetFailures(answer.notUpdated),
  };
  const all = [
    ...Object.values(failures.notCreated),
    ...Object.values(failures.notUpdated),
  ];
  if (all.length > 0) throw new JmapSetError(all);
  return answer as unknown as SetResult;
};

async function listBooks(
  admin: StalwartAdminClient,
  accountId: string,
): Promise<JsonObject[]> {
  const answer = await admin.contacts("AddressBook/get", {
    accountId,
    ids: null,
  });
  if (!Array.isArray(answer.list)) {
    throw new JmapProtocolError("Invalid JMAP answer: AddressBook/get list");
  }
  return answer.list as JsonObject[];
}

/**
 * Create the shared book once. A second call returns the same book: the id is
 * kept in `shared_book`, and a book of the same name already on Stalwart (left
 * by a run that stopped before saving it) is adopted instead of duplicated.
 */
export async function ensureSharedBook(options: {
  db: Db;
  admin: StalwartAdminClient;
  accountId: string;
  now?: () => Date;
}): Promise<{ book: SharedBook; created: boolean }> {
  const { db, admin, accountId } = options;
  const known = getSharedBook(db);
  const books = await listBooks(admin, accountId);
  if (known) {
    if (!books.some((b) => b.id === known.addressBookId)) {
      throw new JmapProtocolError(
        "The shared address book saved in the CRM no longer exists on Stalwart; nothing was recreated.",
      );
    }
    return { book: known, created: false };
  }
  let id = books.find((b) => b.name === SHARED_BOOK_NAME)?.id as
    string | undefined;
  const created = id === undefined;
  if (id === undefined) {
    const answer = asSet(
      await admin.contacts("AddressBook/set", {
        accountId,
        create: { book: { name: SHARED_BOOK_NAME } },
      }),
    );
    id = (answer.created.book as { id?: string } | undefined)?.id;
    if (typeof id !== "string") {
      throw new JmapProtocolError("Stalwart did not return the new book id");
    }
  }
  db.prepare(
    `insert into shared_book (id, address_book_id, account_id, name, created_at)
     values (1, ?, ?, ?, ?)`,
  ).run(
    id,
    accountId,
    SHARED_BOOK_NAME,
    (options.now?.() ?? new Date()).toISOString(),
  );
  return { book: getSharedBook(db)!, created };
}

// Calls run one after the other inside this process: two overlapping calls
// would each read the same `shareWith` map and the second write would drop
// the account added by the first.
let shareChain: Promise<unknown> = Promise.resolve();

/**
 * Share the book with an account (read and write by default). The whole
 * `shareWith` map is read, completed and written back, so the other accounts
 * keep their rights; granting the same rights twice changes nothing.
 *
 * Not proven: this read-then-rewrite of the full `shareWith` map as an UPDATE
 * of an existing book is untested on Stalwart 1.2.1 (the V1 spike only tested
 * `shareWith` at creation). Calls are serialised in this process only, not
 * across processes. Check the result on the real server before relying on it.
 */
export function shareBookWith(options: {
  admin: StalwartAdminClient;
  accountId: string;
  addressBookId: string;
  withAccountId: string;
  rights?: BookRights;
}): Promise<void> {
  const run = shareChain.then(
    () => shareBookNow(options),
    () => shareBookNow(options),
  );
  shareChain = run.catch(() => undefined);
  return run;
}

async function shareBookNow(options: {
  admin: StalwartAdminClient;
  accountId: string;
  addressBookId: string;
  withAccountId: string;
  rights?: BookRights;
}): Promise<void> {
  const { admin, accountId, addressBookId, withAccountId } = options;
  const book = (await listBooks(admin, accountId)).find(
    (b) => b.id === addressBookId,
  );
  if (!book) throw new JmapProtocolError("Address book not found on Stalwart");
  const shares = (book.shareWith ?? {}) as Record<string, BookRights>;
  asSet(
    await admin.contacts("AddressBook/set", {
      accountId,
      update: {
        [addressBookId]: {
          shareWith: {
            ...shares,
            [withAccountId]: options.rights ?? { ...DEFAULT_RIGHTS },
          },
        },
      },
    }),
  );
}
