import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpClient } from "../../providers/http/httpClient";
import { startTestServer } from "../../providers/http/testServer.node";
import { blobPath, createReaderApi } from "./readerApi";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "../../../../../server/test/fixtures/jmap-mail-server";
import { HOSTILE_MESSAGES } from "../../../../../server/test/fixtures/hostile-messages";

// The reader client against the real server app and the JMAP Mail fixture (the
// e2e suite does not run against `server/` yet, so the user-visible criteria are
// proven here and in the component test).
const BYTES = Buffer.from(Array.from({ length: 256 }, (_, i) => 255 - i));

let mail: FakeMailServer;
let server: Awaited<ReturnType<typeof startTestServer>>;
let api: ReturnType<typeof createReaderApi>;

beforeAll(async () => {
  const accounts = defaultMailAccounts();
  const a = accounts["acc-a"]!;
  a.emails.push(
    ...HOSTILE_MESSAGES.map((m, i) => ({
      id: `a-h${i}`,
      threadId: "t-h",
      mailboxIds: { "a-inbox": true },
      keywords: {},
      subject: m.name,
      receivedAt: `2026-11-1${i % 10}T10:00:00Z`,
      htmlBody: [{ partId: "1", type: "text/html" }],
      textBody: [],
      bodyValues: { "1": { value: m.html } },
      attachments: [],
    })),
    {
      id: "a-file",
      threadId: "t-file",
      mailboxIds: { "a-inbox": true },
      keywords: {},
      subject: "File",
      receivedAt: "2026-11-25T10:00:00Z",
      htmlBody: [{ partId: "1", type: "text/html" }],
      textBody: [],
      bodyValues: {
        "1": { value: `<img src="https://tracker.invalid/pixel.gif">` },
      },
      attachments: [
        {
          blobId: "a-bin",
          type: "application/pdf",
          name: "report.pdf",
          size: BYTES.length,
          disposition: "attachment",
        },
      ],
    },
  );
  a.blobs = {
    ...a.blobs,
    "a-bin": {
      type: "application/pdf",
      body: "",
      base64: BYTES.toString("base64"),
    },
  };
  a.emails.push({
    id: "a-rdv",
    threadId: "t-rdv",
    mailboxIds: { "a-inbox": true },
    keywords: {},
    subject: "Rdv",
    receivedAt: "2099-01-05T08:00:00Z",
    from: [{ name: null, email: "p@example.test" }],
    htmlBody: [{ partId: "1", type: "text/plain" }],
    textBody: [{ partId: "1", type: "text/plain" }],
    bodyValues: {
      "1": { value: "Rendez-vous le 12 janvier 2099 à 14h au bureau" },
    },
    attachments: [],
  });
  mail = await startFakeMailServer({ accounts });
  server = await startTestServer({
    stalwartAdmin: { url: mail.origin, key: mail.key },
  });
  server.seedUser("a");
  server.seedUser("b");
  server.logIn({ subject: "acc-a", email: "a" });
  api = createReaderApi(
    createHttpClient({ baseUrl: server.baseUrl, fetchImpl: server.fetchImpl }),
  );
});
afterAll(async () => {
  await server.close();
  await mail.close();
});

describe("reader client against the real server", () => {
  it("gets a hostile message as a sanitized document with no script and no remote address", async () => {
    for (const [i, m] of HOSTILE_MESSAGES.entries()) {
      const content = await api.getContent("acc-a", `a-h${i}`);
      expect(content.document, m.name).toContain("script-src 'none'");
      const body = /<body>([\s\S]*)<\/body>/.exec(content.document)![1]!;
      expect(body, m.name).not.toMatch(
        /<script|<style|<iframe|<object|<form|<svg|<meta|<base|\son\w+=|javascript:|srcset|\ssrc="https?:/i,
      );
    }
  });

  it("blocks remote images until asked, for the one message asked", async () => {
    const blocked = await api.getContent("acc-a", "a-file");
    expect(blocked).toMatchObject({ remoteImages: 1, imagesShown: false });
    expect(blocked.document).not.toContain("tracker.invalid");

    const shown = await api.getContent("acc-a", "a-file", { showImages: true });
    expect(shown.imagesShown).toBe(true);
    expect(shown.document).toContain('src="https://tracker.invalid/pixel.gif"');

    expect((await api.getContent("acc-a", "a-file")).document).not.toContain(
      "tracker.invalid",
    );
  });

  it("downloads an attachment with the same bytes as stored", async () => {
    const content = await api.getContent("acc-a", "a-file");
    const [file] = content.attachments;
    const response = await server.fetchImpl(
      `${server.baseUrl}${blobPath("acc-a", file!.blobId, file!.name)}`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(Buffer.from(await response.arrayBuffer()).equals(BYTES)).toBe(true);
  });

  it("lists a thread, and refuses another user's mailbox", async () => {
    const thread = await api.getThread("acc-a", "t-h");
    expect(thread.items).toHaveLength(HOSTILE_MESSAGES.length);
    await expect(api.getContent("acc-b", "b-m1")).rejects.toMatchObject({
      status: 403,
    });
    await expect(api.getThread("acc-b", "t-b")).rejects.toMatchObject({
      status: 403,
    });
  });

  it("proposes the appointment of a mail until the user dismisses it, and again after the outcome is cleared", async () => {
    const first = await api.getAppointments("acc-a", "a-rdv");
    expect(first.outcome).toBeNull();
    expect(first.candidates[0]).toMatchObject({
      start: "2099-01-12T14:00:00+01:00",
      place: "bureau",
    });

    await api.setOutcome("acc-a", "a-rdv", { action: "dismissed" });
    expect(await api.getAppointments("acc-a", "a-rdv")).toMatchObject({
      candidates: [],
      outcome: "dismissed",
    });

    await api.clearOutcome("acc-a", "a-rdv");
    expect(
      (await api.getAppointments("acc-a", "a-rdv")).candidates,
    ).toHaveLength(1);
  });
});
