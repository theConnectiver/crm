import { authorizeOperator } from "../auth/guard.ts";
import { loadConfig } from "../config.ts";
import { migrate } from "../db/migrate.ts";
import { openDatabase } from "../db/open.ts";
import { createEgressFetch } from "../net/egress.ts";
import { initStalwartAdmin, stalwartAs } from "./admin/index.ts";
import { createStalwartClient } from "./client.ts";
import { migrateToSharedBook } from "./migrateBook.ts";

// Operator command: `node src/stalwart/book-cli.ts --dry-run` counts what the
// move to the shared address book would do and changes nothing; `--apply` does
// it, and refuses to start when mirror rows have no card unless
// `--allow-unmatched` is given. Output is counts and row ids only. Exit 0 on
// success, 1 on an error. This file is the only importer of `authorizeOperator`.

const [flag, extra, ...more] = process.argv.slice(2);
const usage =
  "Usage: node src/stalwart/book-cli.ts --dry-run | --apply [--allow-unmatched]";
if (
  more.length > 0 ||
  (flag !== "--dry-run" && flag !== "--apply") ||
  (extra !== undefined &&
    !(flag === "--apply" && extra === "--allow-unmatched"))
) {
  console.error(usage);
  process.exit(64);
}

const config = loadConfig();
const db = openDatabase(config.databasePath);
migrate(db);
try {
  initStalwartAdmin(config.stalwartAdmin);
  const report = await migrateToSharedBook({
    db,
    client: createStalwartClient({
      config,
      fetchImpl: createEgressFetch({ allowedHosts: config.egressAllowedHosts }),
    }),
    admin: stalwartAs(authorizeOperator()),
    dryRun: flag === "--dry-run",
    allowUnmatched: extra === "--allow-unmatched",
  });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  db.close();
}
