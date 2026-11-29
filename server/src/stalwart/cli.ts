import { loadConfig } from "../config.ts";
import { migrate } from "../db/migrate.ts";
import { openDatabase } from "../db/open.ts";
import { createEgressFetch } from "../net/egress.ts";
import { createStalwartClient } from "./client.ts";
import { isClean } from "./reconcile.ts";
import { createMirror } from "./sync.ts";

// Operator commands: `node src/stalwart/cli.ts report` lists the drift between
// the mirror and Stalwart (exit 2 if any); `... repair` fixes it (`--force`
// also applies removals held back by the safety threshold). Output is
// ids and field names only.

const command = process.argv[2];
const force = process.argv.includes("--force");
if (
  (command !== "report" && command !== "repair") ||
  (force && command !== "repair")
) {
  console.error("Usage: node src/stalwart/cli.ts report | repair [--force]");
  process.exit(64);
}

const config = loadConfig();
const db = openDatabase(config.databasePath);
migrate(db);
try {
  const mirror = createMirror({
    db,
    client: createStalwartClient({
      config,
      fetchImpl: createEgressFetch({ allowedHosts: config.egressAllowedHosts }),
    }),
  });
  if (command === "report") {
    const report = await mirror.reconcile();
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = isClean(report) ? 0 : 2;
  } else {
    process.stdout.write(
      `${JSON.stringify(await mirror.repair({ force }), null, 2)}\n`,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  db.close();
}
