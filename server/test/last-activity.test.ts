import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Db } from "../src/db/open.ts";
import { makeApp } from "./helpers.ts";

let app: FastifyInstance;
let db: Db;
beforeEach(async () => {
  ({ app, db } = await makeApp());
});
afterEach(async () => {
  await app.close();
  db.close();
});

const run = (sql: string, ...params: unknown[]) =>
  db.prepare(sql).run(...(params as never[]));
const lastSeen = (id: number) =>
  (
    db
      .prepare("select last_seen from contacts_summary where id = ?")
      .get(id) as {
      last_seen: string | null;
    }
  ).last_seen;

const contact = (id: number) =>
  run(
    "insert into contact_refs (id, stalwart_id, first_name, last_name, first_seen, last_seen) values (?, ?, 'a', 'b', '2026-01-01T00:00:00Z', '2099-01-01T00:00:00Z')",
    id,
    `s${id}`,
  );

describe("contacts_summary.last_seen", () => {
  it("is NULL for a contact with no activity, whatever the stored column holds", () => {
    contact(1);
    expect(lastSeen(1)).toBeNull();
  });

  it("is the latest of notes, completed tasks, mail links and appointments", () => {
    contact(1);
    run(
      "insert into contact_notes (contact_id, text, date) values (1, 'n', '2026-02-01T00:00:00Z')",
    );
    run(
      "insert into tasks (contact_id, text, done_date) values (1, 'done', '2026-03-01T00:00:00Z')",
    );
    run(
      "insert into tasks (contact_id, text, done_date) values (1, 'open', null)",
    );
    expect(lastSeen(1)).toBe("2026-03-01T00:00:00Z");

    run(
      "insert into users (id, stalwart_account_id, email, role, created_at) values (900, 'acc900', 'u900@x.fr', 'user', 0)",
    );
    run(
      "insert into mail_links (user_id, account_id, message_id, entity_type, entity_id, created_at) values (900, 'a', 'm', 'contact', 1, '2026-04-01T00:00:00Z')",
    );
    expect(lastSeen(1)).toBe("2026-04-01T00:00:00Z");
    run(
      "insert into appointments (uid, organizer_account_id, contact_id, resource_href, created_at) values ('u1', 'acc900', 1, '/x', '2026-05-01T00:00:00Z')",
    );
    expect(lastSeen(1)).toBe("2026-05-01T00:00:00Z");
  });
});
