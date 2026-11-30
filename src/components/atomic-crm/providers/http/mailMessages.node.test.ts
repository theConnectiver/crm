import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpClient } from "./httpClient";
import { startTestServer } from "./testServer.node";
import { createMailApi } from "../../mail/mailbox-switch/mailApi";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "../../../../../server/test/fixtures/jmap-mail-server";

// The message, action and folder calls of the mail client against the real
// server app and the JMAP Mail fixture (the e2e suite does not run against
// `server/` yet, so the user-visible criteria are proven here and in the
// component test).
let mail: FakeMailServer;
let server: Awaited<ReturnType<typeof startTestServer>>;
let api: ReturnType<typeof createMailApi>;

beforeAll(async () => {
  const accounts = defaultMailAccounts();
  accounts["acc-a"]!.mailboxes.push({
    id: "a-trash",
    name: "Trash",
    parentId: null,
    role: "trash",
    sortOrder: 4,
    isSubscribed: true,
  });
  mail = await startFakeMailServer({ accounts });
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

describe("mail client: messages, actions and folders against the real server", () => {
  it("lists the messages of a folder, newest first, and finds one by search", async () => {
    server.logIn({ subject: "acc-a", email: "a" });

    const inbox = await api.listMessages("acc-a", { mailboxId: "a-inbox" });
    const found = await api.listMessages("acc-a", { q: "invoice" });

    expect(inbox.items.map((m) => m.id)).toEqual(["a-m2", "a-m1"]);
    expect(found.items.map((m) => m.subject)).toEqual(["Invoice for A"]);
  });

  it("applies an action and the next read shows it", async () => {
    server.logIn({ subject: "acc-a", email: "a" });

    const result = await api.act("acc-a", {
      ids: ["a-m1"],
      action: "markRead",
    });
    const after = await api.listMessages("acc-a", { mailboxId: "a-inbox" });

    expect(result).toEqual({ updated: ["a-m1"], failed: [] });
    expect(after.items.find((m) => m.id === "a-m1")?.keywords).toEqual({
      $seen: true,
    });
  });

  it("round-trips a folder: create, rename, unsubscribe, delete; and refuses a non-empty one with Stalwart's message", async () => {
    server.logIn({ subject: "acc-a", email: "a" });

    const { id } = await api.createFolder("acc-a", { name: "Projects" });
    await api.updateFolder("acc-a", id, { name: "Deals" });
    await api.updateFolder("acc-a", id, { isSubscribed: false });
    const listed = await api.listMailboxes("acc-a");
    expect(listed.find((m) => m.id === id)).toMatchObject({
      name: "Deals",
      isSubscribed: false,
    });
    await api.deleteFolder("acc-a", id);
    expect((await api.listMailboxes("acc-a")).some((m) => m.id === id)).toBe(
      false,
    );

    await expect(api.deleteFolder("acc-a", "a-inbox")).rejects.toMatchObject({
      status: 409,
      message: "Mailbox is not empty.",
    });
  });

  it("answers 403 to a user on another mailbox, on every call", async () => {
    server.logIn({ subject: "acc-a", email: "a" });

    for (const call of [
      () => api.listMessages("acc-b"),
      () => api.act("acc-b", { ids: ["b-m1"], action: "markRead" }),
      () => api.createFolder("acc-b", { name: "X" }),
      () => api.updateFolder("acc-b", "b-clients", { name: "X" }),
      () => api.deleteFolder("acc-b", "b-clients"),
    ]) {
      await expect(call()).rejects.toMatchObject({ status: 403 });
    }
  });

  it("lets the super-admin act on another user's mailbox", async () => {
    server.logIn({ subject: "acc-root", email: "root" });

    const page = await api.listMessages("acc-b", { mailboxId: "b-inbox" });

    expect(page.items.map((m) => m.id)).toEqual(["b-m1"]);
  });
});
