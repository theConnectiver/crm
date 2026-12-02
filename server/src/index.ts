import { buildApp } from "./app.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { migrate } from "./db/migrate.ts";
import { openDatabase } from "./db/open.ts";
import { startBackupScheduler } from "./ops/backup.ts";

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

  if (!config.push) {
    // Names only, never values: say which VAPID variables are missing.
    const vapidKeys = [
      "VAPID_PUBLIC_KEY",
      "VAPID_PRIVATE_KEY",
      "VAPID_SUBJECT",
    ] as const;
    const missing = vapidKeys.filter((key) => !process.env[key]);
    app.log.info(
      missing.length === vapidKeys.length
        ? "Web Push is off: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT are not all set"
        : `Web Push is off: missing ${missing.join(", ")}`,
    );
  }

  app.pushScheduler?.start();

  const backups = startBackupScheduler(db, config.backup, {
    info: (msg) => app.log.info(msg),
    error: (err, msg) => app.log.error({ err }, msg),
  });

  const stop = async () => {
    await backups.stop();
    await app.pushScheduler?.stop();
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
