import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import {
  buildDocument,
  contentSecurityPolicy,
} from "../src/mail/render/document.ts";
import {
  referencedCids,
  sanitizeMessageHtml,
  textToHtml,
} from "../src/mail/render/sanitize.ts";
import { makeBareApp } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";
import { HOSTILE_MESSAGES } from "./fixtures/hostile-messages.ts";

const ALLOWED_TAGS = new Set(
  "a abbr b blockquote br caption center cite code col colgroup dd del div dl dt em font h1 h2 h3 h4 h5 h6 hr i img ins li mark ol p pre q s small span strong sub sup table tbody td tfoot th thead tr u ul".split(
    " ",
  ),
);
const ALLOWED_ATTRIBUTES = new Set(
  "href title rel target src alt width height class colspan rowspan align valign border cellpadding cellspacing span style dir bgcolor color face size".split(
    " ",
  ),
);
const SAFE_STYLE_VALUE = /^[\w\s#%.,()/:;'"-]*$/;

/** Every tag and attribute of a serialized fragment (the library output is well formed). */
function parse(html: string) {
  const tags: { name: string; attrs: Record<string, string> }[] = [];
  for (const m of html.matchAll(
    /<\s*([a-zA-Z][\w-]*)((?:\s+[^<>]*?)?)\s*\/?>/g,
  )) {
    const attrs: Record<string, string> = {};
    for (const a of (m[2] ?? "").matchAll(
      /([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g,
    )) {
      attrs[a[1]!.toLowerCase()] = a[2] ?? a[3] ?? "";
    }
    tags.push({ name: m[1]!.toLowerCase(), attrs });
  }
  return tags;
}

/** What "rendered without execution and without remote request" means for a sanitized fragment. */
function expectInert(html: string, label: string, imagesShown: boolean) {
  for (const { name, attrs } of parse(html)) {
    expect(ALLOWED_TAGS.has(name), `${label}: tag <${name}>`).toBe(true);
    for (const [key, value] of Object.entries(attrs)) {
      expect(ALLOWED_ATTRIBUTES.has(key), `${label}: attribute ${key}`).toBe(
        true,
      );
      expect(key.startsWith("on"), `${label}: handler ${key}`).toBe(false);
      if (key === "href") {
        expect(value, `${label}: href`).toMatch(/^(https?:|mailto:|tel:)/i);
      } else if (key === "src") {
        const dataImage = /^data:image\/(png|jpeg|gif|webp);base64,/i.test(
          value,
        );
        const shown =
          imagesShown && /^https:\/\/tracker\.invalid\/pixel/.test(value);
        expect(dataImage || shown, `${label}: src ${value}`).toBe(true);
      } else if (key === "style") {
        expect(value, `${label}: style`).toMatch(SAFE_STYLE_VALUE);
        expect(value.toLowerCase(), `${label}: style`).not.toMatch(
          /url|import|expression|behavior|\\|\/\*/,
        );
      } else if (key !== "title") {
        expect(value, `${label}: ${key}`).not.toContain("never-");
      }
    }
  }
  expect(html, label).not.toMatch(/javascript:|vbscript:|srcset|@import/i);
}

describe("sanitizer: hostile messages", () => {
  for (const message of HOSTILE_MESSAGES) {
    it(`renders "${message.name}" without script, handler or remote request`, () => {
      const blocked = sanitizeMessageHtml(message.html);
      expectInert(blocked.html, message.name, false);
      expect(blocked.css).not.toMatch(/url|@import|tracker|</i);
      expect(blocked.html).not.toContain("tracker.invalid/pixel");
      expect(blocked.shownImages).toBe(0);
    });

    it(`keeps "${message.name}" inert even when the images are shown`, () => {
      const shown = sanitizeMessageHtml(message.html, {
        allowRemoteImages: true,
      });
      expectInert(shown.html, message.name, true);
      expect(shown.css).not.toMatch(/url|@import|tracker|</i);
    });
  }

  it("replaces a tracking pixel by a marker and counts it", () => {
    const pixel = HOSTILE_MESSAGES.find((m) => m.name === "tracking pixel")!;
    const out = sanitizeMessageHtml(pixel.html);
    expect(out.html).toContain('class="mail-blocked-image"');
    expect(out.html).not.toContain("<img");
    expect(out.remoteImages).toBe(1);
  });

  it("loads the pixel only when asked, and then only over https", () => {
    const out = sanitizeMessageHtml(
      `<img src="https://tracker.invalid/pixel.gif"><img src="http://tracker.invalid/pixel-http.gif">`,
      { allowRemoteImages: true },
    );
    expect(out.shownImages).toBe(1);
    expect(out.html).toContain('src="https://tracker.invalid/pixel.gif"');
    expect(out.html).not.toContain("pixel-http");
    expect(out.remoteImages).toBe(1);
  });

  it("shows the real address of a link on hover and opens it safely", () => {
    const trap = sanitizeMessageHtml(
      `<a href="https://evil.invalid/login">https://bank.example/secure</a>`,
    );
    expect(trap.html).toContain('href="https://evil.invalid/login"');
    expect(trap.html).toContain('title="https://evil.invalid/login"');
    expect(trap.html).toContain('rel="noopener noreferrer"');
    expect(trap.html).toContain('target="_blank"');
  });

  it("drops the address of a link that is not http, https, mailto or tel, and still adds rel and target", () => {
    const out = sanitizeMessageHtml(`<a href="javascript:alert(1)">x</a>`);
    expect(out.html).not.toContain("href");
    expect(out.html).toContain('rel="noopener noreferrer"');
  });

  it("keeps readable formatting: structure, colors, tables", () => {
    const out = sanitizeMessageHtml(
      `<table width="600"><tr><td style="color:#336699;font-size:14px;text-align:center">Hi <b>there</b></td></tr></table>`,
    );
    expect(out.html).toContain("<table");
    expect(out.html).toContain("color:#336699");
    expect(out.html).toContain("<b>there</b>");
  });

  it("replaces a cid image by its inline data when the server holds it, by a marker otherwise", () => {
    const html = `<img src="cid:logo@x"><img src="cid:gone">`;
    const out = sanitizeMessageHtml(html, {
      inlineImages: new Map([["logo@x", "data:image/png;base64,AAAA"]]),
    });
    expect(out.html).toContain('src="data:image/png;base64,AAAA"');
    expect(out.remoteImages).toBe(1);
    expect([...referencedCids(html)]).toEqual(["logo@x", "gone"]);
  });

  it("escapes a plain-text body", () => {
    expect(textToHtml("<script>x</script> & y")).toBe(
      '<div style="white-space: pre-wrap">&lt;script&gt;x&lt;/script&gt; &amp; y</div>',
    );
  });

  it("puts a strict CSP in the document: nothing but data images, plus https only when shown", () => {
    const off = buildDocument("<p>x</p>", { allowRemoteImages: false });
    const on = buildDocument("<p>x</p>", { allowRemoteImages: true });
    expect(contentSecurityPolicy(false)).toBe(
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'; script-src 'none'",
    );
    expect(off).toContain("img-src data:;");
    expect(on).toContain("img-src data: https:;");
    expect(off).not.toMatch(/<script/i);
    expect(off).toContain('name="referrer" content="no-referrer"');
  });
});

// ---- Through the real routes, against the JMAP fixture --------------------

let current:
  { app: FastifyInstance; db: Db; server: FakeMailServer } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.server.close();
  current = undefined;
});

/** Every byte value, so a text round trip would corrupt it. */
const ALL_BYTES = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
const PDF_BYTES = Buffer.concat([
  Buffer.from("%PDF-1.7\n"),
  ALL_BYTES,
  ALL_BYTES,
]);

function accounts() {
  const base = defaultMailAccounts();
  const a = base["acc-a"]!;
  const hostile = HOSTILE_MESSAGES.map((m, i) => ({
    id: `a-h${i}`,
    threadId: "t-hostile",
    mailboxIds: { "a-inbox": true },
    keywords: {},
    from: [{ name: "Mallory", email: "m@evil.invalid" }],
    subject: m.name,
    receivedAt: `2026-11-2${i % 10}T10:00:0${i % 10}Z`,
    preview: "",
    hasAttachment: false,
    htmlBody: [{ partId: "1", type: "text/html" }],
    textBody: [{ partId: "2", type: "text/plain" }],
    bodyValues: {
      "1": { value: m.html, isTruncated: false },
      "2": { value: `text of ${m.name}`, isTruncated: false },
    },
    attachments: [],
  }));
  // A long thread (past one JMAP page) whose last message sits in Sent.
  const long = Array.from({ length: 205 }, (_, i) => ({
    id: `a-long${i}`,
    threadId: "t-long",
    mailboxIds: (i === 204
      ? { "a-sent": true }
      : { "a-inbox": true }) as Record<string, boolean>,
    keywords: {},
    from: [{ name: null, email: i === 204 ? "a@example.test" : "x@y.test" }],
    subject: "Long",
    receivedAt: new Date(Date.UTC(2026, 10, 1, 0, 0, i)).toISOString(),
    preview: "",
    hasAttachment: false,
    htmlBody: [],
    textBody: [],
    bodyValues: {},
    attachments: [],
  }));
  a.emails.push(
    ...hostile,
    ...long,
    {
      id: "a-att",
      threadId: "t-att",
      mailboxIds: { "a-inbox": true },
      keywords: {},
      subject: "With files",
      receivedAt: "2026-11-25T10:00:00Z",
      from: [{ name: "Zoe", email: "zoe@example.test" }],
      to: [{ name: null, email: "a@example.test" }],
      htmlBody: [{ partId: "1", type: "text/html" }],
      textBody: [{ partId: "2", type: "text/plain" }],
      bodyValues: {
        "1": {
          value: `<p>See <img src="cid:logo"></p><img src="https://tracker.invalid/pixel.gif">`,
        },
        "2": { value: "See attached" },
      },
      attachments: [
        {
          blobId: "a-pdf",
          type: "application/pdf",
          name: "../quote.pdf",
          size: PDF_BYTES.length,
          disposition: "attachment",
        },
        {
          blobId: "a-html",
          type: "text/html",
          name: "page.html",
          size: 20,
          disposition: "attachment",
        },
        {
          blobId: "a-logo",
          type: "image/png",
          name: "logo.png",
          size: 4,
          cid: "logo",
          disposition: "inline",
        },
      ],
    },
    {
      id: "a-textonly",
      threadId: "t-text",
      mailboxIds: { "a-inbox": true },
      keywords: {},
      subject: "Plain",
      receivedAt: "2026-11-26T10:00:00Z",
      from: [{ name: null, email: "p@example.test" }],
      htmlBody: [{ partId: "1", type: "text/plain" }],
      textBody: [{ partId: "1", type: "text/plain" }],
      bodyValues: { "1": { value: "<b>not bold</b>\nline 2" } },
      attachments: [],
    },
    // A second pixel message: showing images for one must not show them for the other.
    {
      id: "a-px2",
      threadId: "t-px2",
      mailboxIds: { "a-inbox": true },
      keywords: {},
      subject: "Second",
      receivedAt: "2026-11-27T10:00:00Z",
      from: [],
      htmlBody: [{ partId: "1", type: "text/html" }],
      textBody: [],
      bodyValues: {
        "1": { value: `<img src="https://tracker.invalid/pixel2.gif">` },
      },
      attachments: [],
    },
  );
  a.blobs = {
    ...a.blobs,
    "a-pdf": {
      type: "application/pdf",
      body: "",
      base64: PDF_BYTES.toString("base64"),
    },
    "a-html": { type: "text/html", body: "<script>alert(1)</script>" },
    "a-logo": {
      type: "image/png",
      body: "",
      base64: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64"),
    },
  };
  base["acc-b"]!.emails[0]!.threadId = "t-b";
  return base;
}

async function setup() {
  const server = await startFakeMailServer({ accounts: accounts() });
  const { app, db } = await makeBareApp(
    { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db, server };
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role);
    return {
      cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
      "sec-fetch-site": "same-origin",
    };
  };
  const a = addUser("a", "user");
  const b = addUser("b", "user");
  const root = addUser("root", "super-admin");
  await app.ready();
  const content = (
    headers: Record<string, string>,
    id: string,
    query = "",
    account = "acc-a",
  ) =>
    app.inject({
      url: `/api/mail/accounts/${account}/messages/${id}/content${query}`,
      headers,
    });
  return { app, server, a, b, root, content };
}

/** The `<body>` of a returned document. */
const bodyOf = (doc: string) => /<body>([\s\S]*)<\/body>/.exec(doc)![1]!;

describe("message content route: hostile messages", () => {
  it("returns every hostile message as an inert document with its own CSP, with no image loaded", async () => {
    const { a, content, server } = await setup();
    for (const [i, m] of HOSTILE_MESSAGES.entries()) {
      const res = await content(a, `a-h${i}`);
      expect(res.statusCode, m.name).toBe(200);
      const body = res.json();
      expect(body.document, m.name).toContain("Content-Security-Policy");
      expect(body.document, m.name).toContain("script-src 'none'");
      expect(body.document, m.name).toContain("img-src data:;");
      expectInert(bodyOf(body.document), m.name, false);
      expect(body.document, m.name).not.toContain("tracker.invalid/pixel");
      expect(body.imagesShown).toBe(false);
      expect(res.headers["cache-control"]).toBe("private, no-store");
    }
    // No request left the CRM for a message image: only JMAP calls reached the fixture.
    expect(
      server.requests.every(
        (r) =>
          (r.method === "POST" && r.url === "/jmap") ||
          (r.method === "GET" && r.url === "/jmap/session"),
      ),
    ).toBe(true);
  });

  it("keeps the same messages inert with the images shown", async () => {
    const { a, content } = await setup();
    for (const [i, m] of HOSTILE_MESSAGES.entries()) {
      const res = await content(a, `a-h${i}`, "?images=true");
      expect(res.statusCode, m.name).toBe(200);
      expectInert(bodyOf(res.json().document), m.name, true);
    }
  });

  it("shows remote images for the one message asked, never for the next", async () => {
    const { a, content } = await setup();
    const blocked = (await content(a, "a-px2")).json();
    expect(blocked.remoteImages).toBe(1);
    expect(blocked.document).not.toContain("pixel2");

    const shown = (await content(a, "a-px2", "?images=true")).json();
    expect(shown.imagesShown).toBe(true);
    expect(shown.document).toContain(
      'src="https://tracker.invalid/pixel2.gif"',
    );
    expect(shown.document).toContain("img-src data: https:;");

    // Same message again without the flag: blocked again, and the other message stays blocked.
    expect((await content(a, "a-px2")).json().document).not.toContain("pixel2");
    expect((await content(a, "a-att")).json().document).not.toContain(
      "tracker.invalid",
    );
  });

  it("shows a plain-text message as escaped text", async () => {
    const { a, content } = await setup();
    const body = (await content(a, "a-textonly")).json();
    expect(bodyOf(body.document)).toContain("&lt;b&gt;not bold&lt;/b&gt;");
    expect(bodyOf(body.document)).not.toContain("<b>");
    expect(body.text).toBe("<b>not bold</b>\nline 2");
  });

  it("answers 404 for an unknown message and for another account's message", async () => {
    const { a, root, content } = await setup();
    expect((await content(a, "nope")).statusCode).toBe(404);
    // B's message id read through A's account does not exist there.
    expect((await content(a, "b-m1")).statusCode).toBe(404);
    expect((await content(root, "b-m1", "", "acc-b")).statusCode).toBe(200);
  });

  it("rejects a malformed message id and a bad images flag", async () => {
    const { a, content } = await setup();
    expect((await content(a, "a%2Fb")).statusCode).toBe(400);
    expect((await content(a, "a-m1", "?images=yes")).statusCode).toBe(400);
  });
});

describe("message render route (SUIVI-4)", () => {
  const render = (
    app: FastifyInstance,
    headers: Record<string, string>,
    id: string,
    query = "",
    account = "acc-a",
  ) =>
    app.inject({
      url: `/api/mail/accounts/${account}/messages/${id}/render${query}`,
      headers,
    });

  it("serves the document as HTML with its own strict CSP, framable by this app only", async () => {
    const { app, a } = await setup();
    const res = await render(app, a, "a-att");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/html; charset=utf-8");
    const nonce = /script-src 'nonce-([A-Za-z0-9_-]{16,})'/.exec(
      String(res.headers["content-security-policy"]),
    )?.[1];
    expect(nonce).toBeTruthy();
    expect(res.headers["content-security-policy"]).toBe(
      `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; frame-ancestors 'self'`,
    );
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.body).toMatch(/^<!doctype html>/);
    expect(res.body).toContain("<style>");
    expect(res.body).not.toContain("tracker.invalid");
  });

  it("serves the content document plus one nonce-bound height script, with a fresh nonce per response", async () => {
    const { app, a, content } = await setup();
    const off = await render(app, a, "a-px2");
    const nonce = /'nonce-([^']+)'/.exec(
      String(off.headers["content-security-policy"]),
    )![1];
    const scripts = off.body.match(/<script\b[^>]*>/g) ?? [];
    expect(scripts).toEqual([`<script nonce="${nonce}">`]);
    expect(off.body).toContain("crm-mail-height");
    expect(off.body).toContain(`script-src 'nonce-${nonce}'`);
    const base = (await content(a, "a-px2")).json().document as string;
    expect(off.body.replace(/<script nonce=.*<\/script>/s, "")).toBe(
      base.replace("script-src 'none'", `script-src 'nonce-${nonce}'`),
    );
    const again = await render(app, a, "a-px2");
    expect(again.headers["content-security-policy"]).not.toBe(
      off.headers["content-security-policy"],
    );
  });

  it("folds the quote with `quote=hide` inside the same single script, same CSP", async () => {
    const { app, a } = await setup();
    const show = await render(app, a, "a-att");
    const explicit = await render(app, a, "a-att", "?quote=show");
    const hide = await render(app, a, "a-att", "?quote=hide");
    const nonceOf = (res: typeof show) =>
      /'nonce-([^']+)'/.exec(
        String(res.headers["content-security-policy"]),
      )![1] as string;
    const same = (res: typeof show, text: string) =>
      text.replaceAll(nonceOf(res), "N");
    expect(same(explicit, explicit.body)).toBe(same(show, show.body));
    expect(show.body).not.toContain("querySelector");
    expect(same(hide, String(hide.headers["content-security-policy"]))).toBe(
      same(show, String(show.headers["content-security-policy"])),
    );
    expect(hide.body.match(/<script\b[^>]*>/g)).toEqual([
      `<script nonce="${nonceOf(hide)}">`,
    ]);
    expect(hide.body.indexOf("querySelector")).toBeGreaterThan(0);
    expect(hide.body.indexOf("querySelector")).toBeLessThan(
      hide.body.indexOf("postMessage"),
    );
    expect((await render(app, a, "a-att", "?quote=no")).statusCode).toBe(400);
  });

  it("allows https images only when shown", async () => {
    const { app, a } = await setup();
    const off = await render(app, a, "a-px2");
    expect(off.headers["content-security-policy"]).toContain("img-src data:;");
    const on = await render(app, a, "a-px2", "?images=true");
    expect(on.body).toContain('src="https://tracker.invalid/pixel2.gif"');
    expect(on.headers["content-security-policy"]).toContain(
      "img-src data: https:;",
    );
  });

  it("keeps every hostile message inert through the route, with no request beyond JMAP", async () => {
    const { app, a, server } = await setup();
    for (const [i, m] of HOSTILE_MESSAGES.entries()) {
      for (const query of ["", "?images=true"]) {
        const res = await render(app, a, `a-h${i}`, query);
        expect(res.statusCode, m.name).toBe(200);
        const nonce = /'nonce-([^']+)'/.exec(
          String(res.headers["content-security-policy"]),
        )![1];
        // The only script is the server's own; none of the mail's survives.
        expect(res.body.match(/<script\b/gi) ?? [], m.name).toHaveLength(1);
        expect(res.body.split(nonce as string), m.name).toHaveLength(3);
        const mail = bodyOf(
          res.body.replace(/<script nonce=.*<\/script>/s, ""),
        );
        expectInert(mail, m.name, query !== "");
      }
    }
    expect(
      server.requests.every(
        (r) =>
          (r.method === "POST" && r.url === "/jmap") ||
          (r.method === "GET" && r.url === "/jmap/session"),
      ),
    ).toBe(true);
  });

  it("answers 403 on another account, 401 without a session, 404 for an unknown message, 400 for a bad id", async () => {
    const { app, a, root } = await setup();
    expect((await render(app, a, "b-m1", "", "acc-b")).statusCode).toBe(403);
    expect(
      (
        await app.inject({
          url: "/api/mail/accounts/acc-a/messages/a-att/render",
          headers: { "sec-fetch-site": "same-origin" },
        })
      ).statusCode,
    ).toBe(401);
    expect((await render(app, a, "nope")).statusCode).toBe(404);
    expect((await render(app, a, "a%2Fb")).statusCode).toBe(400);
    expect((await render(app, root, "b-m1", "", "acc-b")).statusCode).toBe(200);
  });

  it("leaves the app policy untouched: other HTML and data answers keep theirs", async () => {
    const { app, a } = await setup();
    const res = await app.inject({
      url: "/api/mail/accounts/acc-a/messages/a-att/content",
      headers: a,
    });
    expect(res.headers["content-security-policy"]).toBe(
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    expect(res.headers["x-frame-options"]).toBe("DENY");
  });
});

describe("attachments", () => {
  it("lists them and inlines a cid image as data, without a remote request", async () => {
    const { a, content } = await setup();
    const body = (await content(a, "a-att")).json();
    expect(body.attachments.map((x: { name: string }) => x.name)).toEqual([
      "../quote.pdf",
      "page.html",
      "logo.png",
    ]);
    expect(body.attachments[2].inline).toBe(true);
    expect(bodyOf(body.document)).toContain(
      'src="data:image/png;base64,iVBORw=="',
    );
  });

  it("downloads the exact bytes of an attachment through the blob route, as an attachment", async () => {
    const { app, a } = await setup();
    const res = await app.inject({
      url: "/api/mail/accounts/acc-a/blobs/a-pdf?name=quote.pdf",
      headers: a,
    });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(PDF_BYTES)).toBe(true);
    expect(res.headers["content-disposition"]).toMatch(/^attachment;/);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("never lets an HTML attachment be displayed", async () => {
    const { app, a } = await setup();
    const res = await app.inject({
      url: "/api/mail/accounts/acc-a/blobs/a-html?name=page.html",
      headers: a,
    });
    expect(res.headers["content-type"]).toBe("application/octet-stream");
    expect(res.headers["content-disposition"]).toMatch(/^attachment;/);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });
});

describe("thread", () => {
  it("lists the messages of a thread, oldest first", async () => {
    const { app, a } = await setup();
    const res = await app.inject({
      url: "/api/mail/accounts/acc-a/threads/t-hostile",
      headers: a,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.threadId).toBe("t-hostile");
    expect(body.items).toHaveLength(HOSTILE_MESSAGES.length);
    const dates = body.items.map((m: { receivedAt: string }) => m.receivedAt);
    expect(dates).toEqual([...dates].sort());
    expect(Object.keys(body.items[0]).sort()).toEqual([
      "from",
      "hasAttachment",
      "id",
      "keywords",
      "preview",
      "receivedAt",
      "subject",
    ]);
  });

  it("returns every message of a long thread, Sent included, without truncation", async () => {
    const { app, a } = await setup();
    const res = await app.inject({
      url: "/api/mail/accounts/acc-a/threads/t-long",
      headers: a,
    });
    const { items } = res.json();
    expect(items).toHaveLength(205);
    expect(items.at(-1).from[0].email).toBe("a@example.test");
  });

  it("answers 404 for an unknown thread and for another account's thread", async () => {
    const { app, a, root } = await setup();
    const get = (
      headers: Record<string, string>,
      account: string,
      thread: string,
    ) =>
      app.inject({
        url: `/api/mail/accounts/${account}/threads/${thread}`,
        headers,
      });
    expect((await get(a, "acc-a", "t-none")).statusCode).toBe(404);
    expect((await get(a, "acc-a", "t-b")).statusCode).toBe(404);
    expect((await get(root, "acc-b", "t-b")).statusCode).toBe(200);
  });
});

describe("access", () => {
  it("answers 401 without a session, 403 to A on B's account, 200 to the super-admin", async () => {
    const { app, a, root, server } = await setup();
    const urls = [
      "/api/mail/accounts/acc-b/messages/b-m1/content",
      "/api/mail/accounts/acc-b/threads/t-b",
    ];
    for (const url of urls) {
      const anon = await app.inject({
        url,
        headers: { "sec-fetch-site": "same-origin" },
      });
      expect(anon.statusCode, url).toBe(401);
      expect((await app.inject({ url, headers: a })).statusCode, url).toBe(403);
      expect((await app.inject({ url, headers: root })).statusCode, url).toBe(
        200,
      );
    }
    // Only the super-admin's two calls reached the fixture.
    expect(new Set(server.accountsAsked)).toEqual(new Set(["acc-b"]));
  });
});
