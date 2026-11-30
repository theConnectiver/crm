import { operatorActor } from "../auth/operator.ts";
import { loadConfig } from "../config.ts";
import { migrate } from "../db/migrate.ts";
import { openDatabase } from "../db/open.ts";
import { createEgressFetch } from "../net/egress.ts";
import { initStalwartAdmin, stalwartAs } from "./admin/index.ts";
import { createStalwartClient } from "./client.ts";
import { migrateToSharedBook } from "./migrateBook.ts";

// Operator command: `node src/stalwart/book-cli.ts --dry-run` counts what the
// move to the shared address book would do and changes nothing; `--apply` does
// it. Output is counts only. Exit 0 on success, 1 on an error.

const flag = process.argv[2];
if (process.argv.length !== 3 || (flag !== "--dry-run" && flag !== "--apply")) {
  console.error("Usage: node src/stalwart/book-cli.ts --dry-run | --apply");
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
    admin: stalwartAs(operatorActor()),
    dryRun: flag === "--dry-run",
  });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  db.close();
}
