import { describe, expect, it } from "vitest";
import { getMessageContent } from "../src/mail/render/content.ts";
import { buildDocument } from "../src/mail/render/document.ts";
import { sanitizeOrPlain } from "../src/mail/render/plainFallback.ts";
import { sanitizeMessageHtml } from "../src/mail/render/sanitize.ts";

const TRANSACTIONAL = `<!doctype html><html><head><style type="text/css">
<!--
  body { margin:0; padding:0; background:#f4f4f4; }
  .card { border:1px solid #dddddd; border-radius:8px; background-color:#ffffff; }
  a.button:hover { background: linear-gradient(90deg, #06c, rgb(0, 0, 0)); }
  @media only screen and (max-width: 600px) { .card { width:100% !important; } }
-->
</style></head>
<body bgcolor="#f4f4f4" class="page">
<div style="display:none; max-height:0; overflow:hidden">Your order shipped</div>
<table width="600" align="center" bgcolor="ffffff"><tr><td class="card" style="padding-top:24px;margin:0 auto">
<font color="#333333" face="Arial, sans-serif" size="3">Hello</font>
<a class="button" href="https://shop.example/o" style="display:inline-block;background:#0066cc;color:#fff;border-radius:4px;padding:12px 24px">Track</a>
</td></tr></table></body></html>`;

describe("mail reader layout", () => {
  it("keeps the style sheet, its mobile rules and drops nothing of the card", () => {
    const { css } = sanitizeMessageHtml(TRANSACTIONAL);

    expect(css).toContain(
      ".card{border:1px solid #dddddd;border-radius:8px;background-color:#ffffff}",
    );
    expect(css).toContain("body{margin:0;padding:0;background:#f4f4f4}");
    expect(css).toContain("a.button:hover{background:linear-gradient(");
    expect(css).toContain(
      "@media only screen and (max-width: 600px){.card{width:100% !important}}",
    );
  });

  it("keeps the body color, hidden preheader, card and button in the markup", () => {
    const { html } = sanitizeMessageHtml(TRANSACTIONAL);

    expect(html).toContain(
      '<div style="background-color:#f4f4f4" class="page">',
    );
    expect(html).toContain("display:none;max-height:0;overflow:hidden");
    expect(html).toContain('bgcolor="#ffffff"');
    expect(html).toContain('class="card"');
    expect(html).toContain("padding-top:24px;margin:0 auto");
    expect(html).toContain('face="Arial, sans-serif"');
    expect(html).toContain("display:inline-block;background:#0066cc");
    expect(html).toContain("border-radius:4px;padding:12px 24px");
  });

  it("puts the message sheet in the document after the reader's own", () => {
    const { css } = sanitizeMessageHtml("<style>p{color:red}</style><p>x</p>");

    const doc = buildDocument("<p>x</p>", { allowRemoteImages: false, css });

    expect(doc.indexOf("p{color:red}")).toBeGreaterThan(
      doc.indexOf("</style>"),
    );
    expect(doc).toContain("height:auto!important");
  });

  it("hides the marker of a tracking pixel but keeps one for a real image", () => {
    const out = sanitizeMessageHtml(
      `<img src="https://t.invalid/p" width="1" height="1"><img src="https://t.invalid/logo" alt="">`,
    );

    expect(out.html).toBe(
      '<span class="mail-blocked-image"></span><span class="mail-blocked-image">Image</span>',
    );
    expect(out.remoteImages).toBe(2);
    expect(buildDocument(out.html, { allowRemoteImages: false })).toContain(
      ".mail-blocked-image:empty{display:none}",
    );
  });
});

describe("mail reader style sheets: hostile input", () => {
  const cssOf = (sheet: string) =>
    sanitizeMessageHtml(`<style>${sheet}</style>`).css;

  it.each([
    ["@import", "@import url(https://t.invalid/a.css);"],
    ["url()", "p{background:url(https://t.invalid/a)}"],
    ["escaped url", "p{background:u\\72l(https://t.invalid/a)}"],
    ["image-set", "p{background-image:image-set('https://t.invalid/a' 1x)}"],
    [
      "url inside a gradient",
      "p{background:linear-gradient(red, url(//t.invalid/a))}",
    ],
    ["@font-face", "@font-face{font-family:x;src:url(https://t.invalid/f)}"],
    ["@supports", "@supports (display:flex){p{color:red}}"],
    ["quoted selector", 'a[href^="https://t.invalid"]{color:red}'],
    ["syntax error", "p{color:red} q{"],
    ["dark scheme", "@media (prefers-color-scheme: dark){p{color:red}}"],
    ["print", "@media print{p{color:red}}"],
    ["blocked marker", ".mail-blocked-image{display:none}"],
    ["positioning", "p{position:fixed;z-index:9;content:'x'}"],
  ])("drops %s", (_name, sheet) => {
    expect(cssOf(sheet)).toBe("");
  });

  it("cannot break out of the style element", () => {
    const out = sanitizeMessageHtml(
      `<style>p{font-family:"</style><script>alert(1)</script>"}</style>`,
    );

    expect(out.css).not.toContain("<");
    expect(out.html).not.toContain("<script");
  });

  it("honours the media attribute and ignores conditional comments", () => {
    const out = sanitizeMessageHtml(
      `<style media="print">p{color:red}</style><!--[if mso]><style>b{color:red}</style><![endif]--><style media="(max-width: 600px)">i{color:red}</style>`,
    );

    expect(out.css).toBe("@media (max-width: 600px){i{color:red}}");
  });

  it.each([
    ["unclosed style tags", "<style".repeat(100_000)],
    ["unclosed parentheses", `<style>${"(".repeat(190_000)}</style>`],
    [
      "long gradient",
      `<style>p{background:linear-gradient(${"a".repeat(190_000)}}</style>`,
    ],
    ["long value", `<style>p{margin:${"1 ".repeat(90_000)}}</style>`],
  ])("stays fast on %s", (_name, html) => {
    const start = performance.now();

    sanitizeMessageHtml(html);

    expect(performance.now() - start).toBeLessThan(3_000);
  });
});

describe("mail reader: hostile nesting", () => {
  const TWO_MB = 2_000_000;
  const fill = (unit: string, size: number) =>
    unit.repeat(Math.ceil(size / unit.length));

  it.each([
    ["2 MB of unclosed div", fill("<div>", TWO_MB)],
    ["orphan closing tags", fill("</x></div></p>", 500_000)],
    [
      "orphan closing tags under a deep stack",
      "<div>".repeat(499) + fill("</x>", 500_000),
    ],
    ["unclosed b", fill("<b>", TWO_MB)],
    ["2 MB of siblings", fill("<p>x</p>", TWO_MB)],
    ["2 MB of div behind a CDATA", `<![CDATA[>${fill("<div>", TWO_MB)}]]>`],
    [
      "orphan closing tags behind a CDATA",
      `<![CDATA[>${"<div>".repeat(499)}${fill("</x>", 500_000)}]]>`,
    ],
  ])("stays fast on %s", (_name, html) => {
    const start = performance.now();

    sanitizeOrPlain(html, "");

    expect(performance.now() - start).toBeLessThan(2_000);
  });

  it("shows the readable text of a message nested too deep", () => {
    const html = `<style>p{color:red}</style>${"<div>".repeat(600)}<!-- note --><p>Caf&eacute; &lt;b&gt; 1 < 2</p><script>alert(1)</script><a href="javascript:x()">link</a>`;

    const out = sanitizeOrPlain(html, "");

    expect(out.html).toBe(
      '<div style="white-space: pre-wrap">Caf&eacute; &lt;b&gt; 1 &lt; 2\nlink</div>',
    );
    expect(out.css).toBe("");
  });

  it("prefers the text part of a message nested too deep", () => {
    const out = sanitizeOrPlain("<div>".repeat(600), "Hello <there>");

    expect(out.html).toBe(
      '<div style="white-space: pre-wrap">Hello &lt;there&gt;</div>',
    );
  });

  it("says so when a message nested too deep has no text at all", async () => {
    const value = `${"<div>".repeat(600)}<img src="https://t.invalid/p.png">`;
    const admin = {
      mail: async () => ({
        list: [
          {
            id: "m1",
            htmlBody: [{ partId: "1", type: "text/html" }],
            textBody: [{ partId: "1", type: "text/html" }],
            bodyValues: { "1": { value } },
          },
        ],
      }),
    } as unknown as Parameters<typeof getMessageContent>[0];

    const out = await getMessageContent(admin, "a", "m1", {
      showImages: false,
    });

    expect(out?.document).toContain(
      "Ce message ne contient aucun texte affichable.",
    );
  });

  it("keeps the layout of a newsletter with 100 nested tables", () => {
    const html = `${'<table width="600"><tbody><tr><td>'.repeat(100)}<p>News<br></br>today${"</td></tr></tbody></table>".repeat(100)}`;

    const out = sanitizeOrPlain(html, "");

    expect(out.html.match(/<table width="600">/g)).toHaveLength(100);
    expect(out.html).toContain("News");
  });

  it("does not count implied or void closes as nesting", () => {
    const html = "<ul>" + "<li>a<p>b<br></br></p></p><img>".repeat(1_000);

    expect(sanitizeOrPlain(html, "").html).toContain("<li>");
  });

  it("refuses a line break inside a quoted font name", () => {
    const out = sanitizeMessageHtml(
      `<style>p{font-family:"a\nb"}i{font-family:"a b"}</style>`,
    );

    expect(out.css).toBe('i{font-family:"a b"}');
  });
});
