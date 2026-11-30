import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpClient } from "./httpClient";
import { startTestServer } from "./testServer.node";
import { createComposeApi } from "../../mail/compose/composeApi";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "../../../../../server/test/fixtures/jmap-mail-server";

// The composer client against the real server app and the JMAP Mail fixture.
// The test server names a user's Stalwart account `acc-<email>`; the fixture
// holds `acc-a` and `acc-b`, each with its identities.
let mail: FakeMailServer;
let server: Awaited<ReturnType<typeof startTestServer>>;
let api: ReturnType<typeof createComposeApi>;

beforeAll(async () => {
  const accounts = defaultMailAccounts();
  for (const [prefix, id] of [
    ["a", "acc-a"],
    ["b", "acc-b"],
  ] as const) {
    accounts[id]!.mailboxes.push({
      id: `${prefix}-drafts`,
      name: "Drafts",
      parentId: null,
      role: "drafts",
      sortOrder: 6,
      isSubscribed: true,
    });
  }
  accounts["acc-b"]!.mailboxes.push({
    id: "b-sent",
    name: "Sent",
    parentId: null,
    role: "sent",
    sortOrder: 7,
    isSubscribed: true,
  });
  Object.assign(accounts["acc-a"]!.emails[0]!, {
    from: [{ name: "Zoe", email: "zoe@example.test" }],
    to: [{ email: "a@example.test" }],
    messageId: ["m1@zoe.test"],
    htmlBody: [{ partId: "p1", type: "text/html" }],
    bodyValues: { p1: { value: "<p>Hello</p>" } },
  });
  mail = await startFakeMailServer({ accounts });
  server = await startTestServer({
    stalwartAdmin: { url: mail.origin, key: mail.key },
  });
  server.seedUser("a");
  server.seedUser("b");
  server.seedUser("root", "super-admin");
  server.seedContact({
    firstName: "Marie",
    lastName: "Martin",
    email: "marie@acme.test",
  });
  api = createComposeApi(
    createHttpClient({ baseUrl: server.baseUrl, fetchImpl: server.fetchImpl }),
  );
});
afterAll(async () => {
  await server.close();
  await mail.close();
});

describe("composer client against the real server", () => {
  it("lists the identities of the user's own mailbox and a 403 on another one", async () => {
    server.logIn({ subject: "acc-a", email: "a" });

    const own = await api.identities("acc-a");
    expect(own.identities.map((i) => i.email)).toEqual([
      "a@example.test",
      "sales@example.test",
    ]);
    expect(own.limits.attachmentMaxBytes).toBe(25 * 1024 * 1024);
    await expect(api.identities("acc-b")).rejects.toMatchObject({
      status: 403,
    });
  });

  it("sends from an identity: the other mailbox receives it and the copy is kept in Sent", async () => {
    server.logIn({ subject: "acc-a", email: "a" });

    const sent = await api.send("acc-a", {
      identityId: "a-id1",
      to: [{ email: "b@example.test" }],
      cc: [],
      bcc: [],
      subject: "Hello B",
      html: "<p>Hi</p>",
      attachments: [],
    });

    const received = mail
      .account("acc-b")
      .emails.filter((e) => e.subject === "Hello B");
    expect(received).toHaveLength(1);
    expect(
      mail.account("acc-a").emails.find((e) => e.id === sent.id)?.mailboxIds,
    ).toEqual({
      "a-sent": true,
    });
  });

  it("refuses an identity that is not the mailbox's own", async () => {
    server.logIn({ subject: "acc-a", email: "a" });

    await expect(
      api.send("acc-a", {
        identityId: "b-id1",
        to: [{ email: "b@example.test" }],
        cc: [],
        bcc: [],
        subject: "As B",
        html: "",
        attachments: [],
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("lets the super-admin send from another mailbox with that mailbox's identity", async () => {
    server.logIn({ subject: "acc-root", email: "root" });

    await api.send("acc-b", {
      identityId: "b-id1",
      to: [{ email: "a@example.test" }],
      cc: [],
      bcc: [],
      subject: "From B by root",
      html: "",
      attachments: [],
    });

    expect(
      mail.submissions.some(
        (s) =>
          s.accountId === "acc-b" &&
          (s.envelope.mailFrom as { email: string }).email === "b@example.test",
      ),
    ).toBe(true);
  });

  it("saves a draft, reads it back, and replaces it with a new version", async () => {
    server.logIn({ subject: "acc-a", email: "a" });

    const first = await api.saveDraft("acc-a", {
      identityId: "a-id1",
      to: [{ email: "b@example.test" }],
      cc: [],
      bcc: [{ email: "hidden@example.test" }],
      subject: "WIP",
      html: "<p>Half</p>",
      attachments: [],
    });
    const back = await api.readDraft("acc-a", first.id);
    expect(back).toMatchObject({
      subject: "WIP",
      identityId: "a-id1",
      bcc: [{ email: "hidden@example.test" }],
      html: "<p>Half</p>",
    });

    const second = await api.saveDraft("acc-a", {
      identityId: "a-id1",
      to: [{ email: "b@example.test" }],
      cc: [],
      bcc: [],
      subject: "WIP 2",
      html: "<p>More</p>",
      attachments: [],
      draftId: first.id,
    });
    await expect(api.readDraft("acc-a", first.id)).rejects.toMatchObject({
      status: 404,
    });
    expect((await api.readDraft("acc-a", second.id)).subject).toBe("WIP 2");
  });

  it("uploads a 5 MB file that arrives intact, and refuses one over the limit with a 413", async () => {
    server.logIn({ subject: "acc-a", email: "a" });
    const bytes = new Uint8Array(5 * 1024 * 1024).map((_, i) => (i * 7) % 256);

    const ref = await api.upload(
      "acc-a",
      new File([bytes], "five.bin", { type: "application/octet-stream" }),
    );
    expect(ref).toMatchObject({ name: "five.bin", size: bytes.length });
    await api.send("acc-a", {
      identityId: "a-id1",
      to: [{ email: "b@example.test" }],
      cc: [],
      bcc: [],
      subject: "With file",
      html: "",
      attachments: [ref],
    });
    const received = mail
      .account("acc-b")
      .emails.find((e) => e.subject === "With file")!;
    const [file] = received.attachments as { blobId: string }[];
    expect(
      Buffer.from(mail.account("acc-b").blobs![file!.blobId]!.bytes!).equals(
        Buffer.from(bytes),
      ),
    ).toBe(true);

    await expect(
      api.upload(
        "acc-a",
        new File([new Uint8Array(25 * 1024 * 1024 + 1)], "big.bin"),
      ),
    ).rejects.toMatchObject({
      status: 413,
      message: "Attachment larger than 25 MB.",
    });
  });

  it("proposes the contacts of the shared book from three letters", async () => {
    server.logIn({ subject: "acc-a", email: "a" });

    expect(await api.suggest("acc-a", "mar")).toEqual([
      {
        contactId: expect.any(Number),
        name: "Marie Martin",
        email: "marie@acme.test",
      },
    ]);
    await expect(api.suggest("acc-a", "ma")).rejects.toMatchObject({
      status: 400,
    });
  });

  it("fills a reply with the recipient, the Re: subject and the quote", async () => {
    server.logIn({ subject: "acc-a", email: "a" });

    const prefill = await api.replyPrefill("acc-a", "a-m1", "reply");

    expect(prefill).toMatchObject({
      to: [{ name: "Zoe", email: "zoe@example.test" }],
      subject: "Re: Quote for A",
      quoteHtml: "<p>Hello</p>",
      identityId: "a-id1",
    });
    await expect(
      api.replyPrefill("acc-a", "b-m1", "reply"),
    ).rejects.toMatchObject({ status: 404 });
  });
});
