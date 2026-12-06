import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The event channel of the hub (HUB-22): a mail.changed event refetches the
// open timeline within 3 s; without a stream the polling fallback does within
// 20 s; the payload is never drawn. The timeline answers are stubbed (no mail
// index can be seeded here), the real stream is only checked for its opening.
// The waits are bounded expectations on state, never fixed sleeps.

test.describe.configure({ mode: "serial" });

const people = actors();
const lastName = unique("Events");
let contactId = 0;

const mail = (id: string, ts: number, subject: string) => ({
  id,
  kind: "mail",
  ts,
  threadId: "t1",
  direction: "in",
  mailboxRole: "inbox",
  subject,
  hasAttachment: false,
  senderVerified: true,
});
const NOW = Date.now();
const FIRST = [mail("m1", NOW - 60_000, "Devis")];
const WITH_NEW = [mail("m2", NOW, "Facture"), ...FIRST];
const TIMELINE = /\/api\/contacts\/\d+\/timeline/;

async function sessionContext(browser: Browser): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: "fr-FR",
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  await ctx.addCookies([
    {
      name,
      value: value.join("="),
      domain: new URL(baseUrl).hostname,
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
  return ctx;
}

/** Answers the timeline from `state.delivered`; the message content is empty text. */
async function stub(page: Page, state: { delivered: boolean }) {
  await page.route(TIMELINE, (route) =>
    route.fulfill({
      json: {
        items: state.delivered ? WITH_NEW : FIRST,
        nextCursor: null,
      },
    }),
  );
  await page.route(/\/messages\/[^/]+\/content/, (route) => {
    const id = /\/messages\/([^/]+)\/content/.exec(route.request().url())![1];
    return route.fulfill({
      json: {
        id,
        threadId: "t1",
        subject: "",
        from: [],
        to: [],
        cc: [],
        replyTo: [],
        receivedAt: null,
        document: "",
        text: "Bonjour",
        remoteImages: 0,
        imagesShown: false,
        attachments: [],
      },
    });
  });
}

/** Replaces EventSource by a fake the test drives with `window.__emitMail`. */
async function fakeStream(page: Page) {
  await page.addInitScript(() => {
    type Listener = (event: { data: string }) => void;
    class FakeEventSource {
      onopen: (() => void) | null = null;
      onerror: (() => void) | null = null;
      listeners: Record<string, Listener[]> = {};
      constructor() {
        (window as unknown as { __source: FakeEventSource }).__source = this;
        setTimeout(() => this.onopen?.(), 0);
      }
      addEventListener(type: string, listener: Listener) {
        (this.listeners[type] ??= []).push(listener);
      }
      close() {}
    }
    (window as unknown as { EventSource: unknown }).EventSource =
      FakeEventSource;
    (window as unknown as { __emitMail: (data: string) => void }).__emitMail = (
      data,
    ) => {
      const source = (window as unknown as { __source: FakeEventSource })
        .__source;
      for (const l of source.listeners["mail.changed"] ?? []) l({ data });
    };
  });
}

const logOf = (page: Page) =>
  page.getByRole("log", { name: "Échanges avec le contact" });

test.beforeAll(async () => {
  const ada = await people.root.post("/api/contacts", {
    first_name: "Ada",
    last_name: lastName,
    email_jsonb: [],
    phone_jsonb: [],
  });
  expect(ada.status).toBe(201);
  contactId = ada.json<{ id: number }>().id;
});

test("the open hub opens the real event stream with the session", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser);
  const page = await ctx.newPage();
  await stub(page, { delivered: false });
  const opened = page.waitForResponse(/\/api\/events$/);
  await page.goto(`/#/contacts/${contactId}/show`);

  const response = await opened;
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/event-stream");
  await ctx.close();
});

test("a mail.changed event shows the new mail within 3 s and draws nothing of the payload", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser);
  const page = await ctx.newPage();
  const state = { delivered: false };
  await stub(page, state);
  await fakeStream(page);
  await page.goto(`/#/contacts/${contactId}/show`);
  const log = logOf(page);
  await expect(log.getByRole("article")).toHaveCount(1);

  state.delivered = true;
  await page.evaluate(
    ([id]) =>
      (window as unknown as { __emitMail: (d: string) => void }).__emitMail(
        JSON.stringify({
          type: "mail.changed",
          contactIds: [id],
          unknown: false,
          subject: "SECRET-SUBJECT-DO-NOT-RENDER",
        }),
      ),
    [contactId],
  );

  await expect(log.getByRole("article")).toHaveCount(2, { timeout: 3_000 });
  await expect(page.getByText("SECRET-SUBJECT-DO-NOT-RENDER")).toHaveCount(0);
  await ctx.close();
});

test("without a stream the polling fallback shows the new mail within 20 s", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser);
  const page = await ctx.newPage();
  const state = { delivered: false };
  await stub(page, state);
  await page.addInitScript(() => {
    (window as unknown as { EventSource: unknown }).EventSource = undefined;
  });
  await page.goto(`/#/contacts/${contactId}/show`);
  const log = logOf(page);
  await expect(log.getByRole("article")).toHaveCount(1);

  state.delivered = true;

  await expect(log.getByRole("article")).toHaveCount(2, { timeout: 20_000 });
  await ctx.close();
});
