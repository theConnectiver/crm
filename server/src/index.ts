import { buildApp } from "./app.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { migrate } from "./db/migrate.ts";
import { openDatabase } from "./db/open.ts";
import { startBackupScheduler } from "./ops/backup.ts";
import { startRestoreDrillScheduler } from "./ops/restoreDrill.ts";

async function main(): Promise<void> {
  const config = loadConfig();
  const db = openDatabase(config.databasePath);
  migrate(db);
  const app = await buildApp({ config, db });
  if (config.sessionSecretSource === "generated") {
    // Path only: the secret itself is never logged.
    app.log.info(
      { path: config.sessionSecretPath },
      "session secret generated",
    );
  }

  if (config.pushKeysSource === "generated") {
    // Path only: the keys themselves are never logged.
    app.log.info({ path: config.pushKeysPath }, "Web Push keys generated");
  } else if (config.pushKeysSource === "file") {
    app.log.info({ path: config.pushKeysPath }, "Web Push keys read from file");
  }

  app.pushScheduler.start();
  app.intakeScheduler.start();
  app.automationScheduler.start();
  app.eventIndexScheduler.start();
  app.mailFeed.start();

  const backups = startBackupScheduler(db, config.backup, {
    info: (msg) => app.log.info(msg),
    error: (err, msg) => app.log.error({ err }, msg),
  });
  const drills = startRestoreDrillScheduler(
    db,
    { dir: config.backup.dir, intervalMs: config.restoreDrill.intervalMs },
    {
      info: (msg) => app.log.info(msg),
      error: (err, msg) => app.log.error({ err }, msg),
    },
  );

  const stop = async () => {
    await backups.stop();
    await drills.stop();
    await app.pushScheduler.stop();
    await app.intakeScheduler.stop();
    await app.automationScheduler.stop();
    await app.eventIndexScheduler.stop();
    await app.mailFeed.stop();
    await app.close();
    db.close();
  };
  process.once("SIGTERM", () => void stop());
  process.once("SIGINT", () => void stop());

  await app.listen({ host: config.host, port: config.port });
}

main().catch((error: unknown) => {
  // Config errors list variable names only, never values.
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
});
