import Database from "better-sqlite3";

export type Db = Database.Database;

/** Open the SQLite file with WAL, enforced foreign keys and a busy timeout. */
export function openDatabase(path: string): Db {
  const db = new Database(path);
  const mode = db.pragma("journal_mode = WAL", { simple: true });
  if (mode !== "wal") {
    db.close();
    throw new Error(`SQLite refused WAL mode (got "${String(mode)}")`);
  }
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.pragma("synchronous = NORMAL");
  return db;
}
