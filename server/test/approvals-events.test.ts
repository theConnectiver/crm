import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { createApprovalStore } from "../src/approvals/store.ts";

let db: Db | undefined;
afterEach(() => {
  db?.close();
  db = undefined;
});

const setup = () => {
  db = openDatabase(join(mkdtempSync(join(tmpdir(), "appr-")), "t.db"));
  migrate(db);
  const clock = { t: 1_000 };
  const changes: (number | null)[] = [];
  const store = createApprovalStore(
    db,
    () => clock.t,
    { ttlMs: 500, maxPending: 20 },
    (userId) => changes.push(userId),
  );
  const create = (userId: number | null) =>
    store.create({
      requester: "token:1",
      principal: { kind: "token", id: 1, scope: "write", domains: null },
      userId,
      method: "DELETE",
      url: "/api/contacts/1",
      body: undefined,
      summary: "x",
      preview: undefined,
      risk: "high",
    });
  return { store, clock, changes, create };
};

describe("approval change events", () => {
  it("announces the owner when an action is held, then when it is decided", () => {
    const { store, changes, create } = setup();
    const action = create(7);
    expect(changes).toEqual([7]);
    expect(store.decide(action.id, "rejected", "me")).toBe(true);
    expect(changes).toEqual([7, 7]);
  });

  it("stays silent when a decision changes nothing", () => {
    const { store, changes, create } = setup();
    const action = create(7);
    store.decide(action.id, "rejected", "me");
    changes.length = 0;
    expect(store.decide(action.id, "approved", "me")).toBe(false);
    expect(changes).toEqual([]);
  });

  it("announces each owner once when due actions expire", () => {
    const { store, clock, changes, create } = setup();
    create(7);
    create(7);
    create(8);
    changes.length = 0;
    clock.t = 1_500;
    expect(store.expireDue()).toBe(3);
    expect(changes.sort()).toEqual([7, 8]);
    changes.length = 0;
    expect(store.expireDue()).toBe(0);
    expect(changes).toEqual([]);
  });
});
