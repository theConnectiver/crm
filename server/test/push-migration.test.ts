import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultMigrationsDir, migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { tempDir } from "./helpers.ts";

let db: Db | undefined;
afterEach(() => {
  db?.close();
  db = undefined;
});

const fresh = () => {
  db = openDatabase(join(tempDir(), "crm.db"));
  migrate(db, defaultMigrationsDir);
  db.prepare(
    "insert into users (stalwart_account_id, email, role, created_at) values ('a', 'a@b.c', 'user', 0)",
  ).run();
  return db;
};
const sub = (endpoint: string) =>
  `insert into push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at) values ('${endpoint}', 1, '${endpoint}', 'k', 'a', 'now')`;

describe("migration 0023 (push)", () => {
  it("rejects a second subscription with the same endpoint", () => {
    const d = fresh();
    d.exec(sub("e1"));
    expect(() =>
      d.exec(sub("e1").replace("values ('e1'", "values ('other'")),
    ).toThrow(/UNIQUE/);
  });

  it("defaults failure_count to 0 and every preference to on", () => {
    const d = fresh();
    d.exec(sub("e1"));
    d.exec("insert into push_prefs (user_id) values (1)");
    expect(
      d.prepare("select failure_count from push_subscriptions").get(),
    ).toEqual({ failure_count: 0 });
    expect(
      d
        .prepare("select mail, invitation, reminder, overdue from push_prefs")
        .get(),
    ).toEqual({ mail: 1, invitation: 1, reminder: 1, overdue: 1 });
  });

  it("deletes a user's push rows when the user is deleted", () => {
    const d = fresh();
    d.exec(sub("e1"));
    d.exec("insert into push_prefs (user_id) values (1)");
    d.exec("insert into push_cursors values (1, 'mail', '{}', 'now')");
    d.exec("insert into push_sent values (1, 'k', 'now')");
    d.exec("delete from users where id = 1");
    for (const t of [
      "push_subscriptions",
      "push_prefs",
      "push_cursors",
      "push_sent",
    ])
      expect(d.prepare(`select count(*) as n from ${t}`).get()).toEqual({
        n: 0,
      });
  });
});
