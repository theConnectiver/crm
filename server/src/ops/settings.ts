import { dirname, join } from "node:path";
import { z } from "zod";

/** Backup variables, shared by the server config and the backup CLI. */
export const backupEnvShape = {
  // 0 disables the schedule. Fractions are allowed (0.5 = every 30 minutes).
  BACKUP_INTERVAL_HOURS: z.coerce.number().min(0).max(8760).default(24),
  // Default: a `backups` folder next to the database file.
  BACKUP_DIR: z.string().min(1).optional(),
  BACKUP_KEEP: z.coerce.number().int().min(1).default(7),
  // Nightly restore drill: 0 disables it. Fractions are allowed.
  RESTORE_DRILL_INTERVAL_HOURS: z.coerce.number().min(0).max(8760).default(24),
};

export type BackupSettings = {
  /** 0 means no scheduled backup. */
  intervalMs: number;
  dir: string;
  keep: number;
};

type BackupEnv = {
  BACKUP_INTERVAL_HOURS: number;
  BACKUP_DIR?: string | undefined;
  BACKUP_KEEP: number;
};

export function toBackupSettings(
  env: BackupEnv,
  databasePath: string,
): BackupSettings {
  return {
    intervalMs: Math.round(env.BACKUP_INTERVAL_HOURS * 3_600_000),
    dir: env.BACKUP_DIR ?? join(dirname(databasePath), "backups"),
    keep: env.BACKUP_KEEP,
  };
}

/** Parse only the backup variables (the CLI has no session secret). */
export function loadBackupSettings(
  env: NodeJS.ProcessEnv,
  databasePath: string,
): BackupSettings {
  return toBackupSettings(z.object(backupEnvShape).parse(env), databasePath);
}

export type RestoreDrillSettings = {
  /** 0 means no scheduled restore drill. */
  intervalMs: number;
};

export function toRestoreDrillSettings(env: {
  RESTORE_DRILL_INTERVAL_HOURS: number;
}): RestoreDrillSettings {
  return {
    intervalMs: Math.round(env.RESTORE_DRILL_INTERVAL_HOURS * 3_600_000),
  };
}
