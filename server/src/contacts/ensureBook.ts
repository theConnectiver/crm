import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import type { JmapClient } from "../stalwart/client.ts";
import {
  migrateToSharedBook,
  MigrationLockedError,
} from "../stalwart/migrateBook.ts";
import { getSharedBook } from "../stalwart/sharedBook.ts";

/**
 * Prepares the shared address book the first time a contact write needs it.
 * Until now only the operator command (`book:migrate`) did; a fresh install
 * answered 503 "not ready" to every contact create until someone ran it.
 *
 * It is the same migration as the command, with the same guarantees: the
 * cards of the service account's own book are copied (never moved), a rerun
 * creates nothing twice, and the sync pass skips its turn while it runs.
 * Mirror rows with no card in the source book are left as they are, as with
 * `--allow-unmatched`.
 */
export type BookInit = (admin: StalwartAdminClient) => Promise<void>;

export function createBookInit(db: Db, client: JmapClient): BookInit {
  // One run at a time in this process: two first creates share the same run.
  let running: Promise<void> | null = null;
  return (admin) => {
    running ??= run(db, client, admin).finally(() => {
      running = null;
    });
    return running;
  };
}

async function run(
  db: Db,
  client: JmapClient,
  admin: StalwartAdminClient,
): Promise<void> {
  try {
    await migrateToSharedBook({
      db,
      client,
      admin,
      dryRun: false,
      allowUnmatched: true,
    });
  } catch (error) {
    // Another process (or the operator command) is setting the book up.
    if (error instanceof MigrationLockedError) {
      throw new HttpError(
        503,
        "The shared address book is being set up. Try again in a few seconds.",
      );
    }
    throw error;
  }
}

/** True once cards can be written: the book exists and the migration is done. */
export const isBookReady = (db: Db): boolean =>
  Boolean(getSharedBook(db)?.migratedAt);
