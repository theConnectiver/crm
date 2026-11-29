import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "./open.ts";

const FILE_PATTERN = /^(\d{4})_[a-z0-9_]+\.sql$/;

export const defaultMigrationsDir = new URL("../../migrations", import.meta.url)
  .pathname;

/**
 * Apply numbered `.sql` files in order, each in its own transaction.
 * Already applied files are skipped; a changed applied file is an error.
 * Returns the names applied by this call.
 */
export function migrate(db: Db, dir: string = defaultMigrationsDir): string[] {
  db.exec(`create table if not exists schema_migrations (
    version integer primary key,
    name text not null,
    checksum text not null,
    applied_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`);

  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const seen = new Set<number>();
  const applied: string[] = [];

  for (const name of files) {
    const match = FILE_PATTERN.exec(name);
    if (!match) throw new Error(`Bad migration file name: ${name}`);
    const version = Number(match[1]);
    if (seen.has(version))
      throw new Error(`Duplicate migration number ${version}`);
    seen.add(version);

    const sql = readFileSync(join(dir, name), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const row = db
      .prepare("select checksum from schema_migrations where version = ?")
      .get(version) as { checksum: string } | undefined;

    if (row) {
      if (row.checksum !== checksum) {
        throw new Error(`Migration ${name} changed after it was applied`);
      }
      continue;
    }

    // Foreign keys cannot be toggled inside a transaction. Off lets a file
    // recreate a table without cascading into its children (SQLite's documented
    // procedure); the check below proves nothing is left dangling.
    db.pragma("foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec(sql);
        if ((db.pragma("foreign_key_check") as unknown[]).length > 0) {
          throw new Error(`Migration ${name} left dangling foreign keys`);
        }
        db.prepare(
          "insert into schema_migrations (version, name, checksum) values (?, ?, ?)",
        ).run(version, name, checksum);
      })();
    } finally {
      db.pragma("foreign_keys = ON");
    }
    applied.push(name);
  }
  return applied;
}
