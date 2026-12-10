import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpClient } from "./httpClient";
import { startTestServer } from "./testServer.node";
import { createMailApi } from "../../mail/mailbox-switch/mailApi";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "../../../../../server/test/fixtures/jmap-mail-server";

// The mail client against the real server app and the JMAP Mail fixture.
// The test server names a user's Stalwart account `acc-<email>`, and the
// fixture holds the accounts `acc-a` and `acc-b`, plus the super-admin's own
// `acc-root`: the list the switcher gets comes from Stalwart, not the CRM users.
let mail: FakeMailServer;
let server: Awaited<ReturnType<typeof startTestServer>>;
let api: ReturnType<typeof createMailApi>;

beforeAll(async () => {
  mail = await startFakeMailServer({
    accounts: {
      ...defaultMailAccounts(),
      "acc-root": { address: "root@example.test", mailboxes: [], emails: [] },
    },
  });
  server = await startTestServer({
    stalwartAdmin: { url: mail.origin, key: mail.key },
  });
  server.seedUser("a");
  server.seedUser("b");
  server.seedUser("root", "super-admin");
  api = createMailApi(
    createHttpClient({ baseUrl: server.baseUrl, fetchImpl: server.fetchImpl }),
  );
});
afterAll(async () => {
  await server.close();
  await mail.close();
});

describe("mail API client against the real server", () => {
  it("gives a plain user their own mailbox only, and a 403 on another one", async () => {
    server.logIn({ subject: "acc-a", email: "a" });

    expect(await api.listAccounts()).toEqual([
      { accountId: "acc-a", email: "a" },
    ]);
    const own = await api.listMailboxes("acc-a");
    expect(own.filter((m) => m.role !== "archive").map((m) => m.id)).toEqual([
      "a-inbox",
      "a-sent",
    ]);
    expect(own.filter((m) => m.role === "archive")).toHaveLength(1);
    await expect(api.listMailboxes("acc-b")).rejects.toMatchObject({
      status: 403,
    });
  });

  it("lets the super-admin list every account and open another user's folders", async () => {
    server.logIn({ subject: "acc-root", email: "root" });

    const accounts = await api.listAccounts();
    const folders = await api.listMailboxes("acc-b");

    expect(accounts.map((a) => a.accountId)).toEqual([
      "acc-a",
      "acc-b",
      "acc-root",
    ]);
    expect(
      folders.filter((m) => m.role !== "archive").map((m) => m.id),
    ).toEqual(["b-inbox", "b-clients"]);
    const archives = folders.filter((m) => m.role === "archive");
    expect(archives).toHaveLength(1);
    expect(archives[0].name).toMatch(/archive/i);
    const again = await api.listMailboxes("acc-b");
    expect(again.filter((m) => m.role === "archive")).toHaveLength(1);
    expect(again).toHaveLength(folders.length);
  });
});
