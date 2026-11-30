import { describe, expect, it } from "vitest";
import {
  MAX_MARKUP_OPENERS,
  htmlToText,
  sanitizeHtml,
  textToHtml,
  withSignature,
} from "../src/mail/submit/sanitize.ts";
import {
  checkRecipients,
  isValidAddress,
} from "../src/mail/submit/addresses.ts";
import {
  prefixedSubject,
  prefill,
  threadingHeaders,
  type Original,
} from "../src/mail/submit/original.ts";

describe("outgoing HTML allow-list", () => {
  it("keeps the formatting the composer produces", () => {
    const html =
      '<p>Hello <strong>you</strong> and <em>them</em></p><ul><li>one</li></ul><a href="https://example.test/x?a=1&b=2">link</a>';
    expect(sanitizeHtml(html)).toBe(
      '<p>Hello <strong>you</strong> and <em>them</em></p><ul><li>one</li></ul><a href="https://example.test/x?a=1&amp;b=2" rel="noopener noreferrer">link</a>',
    );
  });

  it("drops scripts with their content, event handlers, styles and images", () => {
    const out = sanitizeHtml(
      '<p onclick="x()" style="color:red">a</p><script>alert(1)</script><img src=x onerror=alert(1)><style>p{}</style><iframe src="https://evil.test"></iframe>b',
    );
    expect(out).toBe("<p>a</p>b");
  });

  it("refuses javascript, data and obfuscated links but keeps mailto", () => {
    for (const href of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "java&#115;cript:alert(1)",
      "java&#x73;cript&colon;alert(1)",
      " \tjavascript:alert(1)",
      "java\nscript:alert(1)",
      "data:text/html,<script>1</script>",
      "//evil.test/x",
      "/relative",
    ]) {
      expect(sanitizeHtml(`<a href="${href}">x</a>`), href).toBe("<a>x</a>");
    }
    expect(sanitizeHtml('<a href="mailto:a@example.test">x</a>')).toContain(
      'href="mailto:a@example.test"',
    );
  });

  it("escapes stray angle brackets and rebuilds unbalanced tags", () => {
    expect(sanitizeHtml("1 < 2 > 0 <b>bold<p>x")).toBe(
      "1 &lt; 2 &gt; 0 <b>bold<p>x</p></b>",
    );
    expect(sanitizeHtml("</div>text</b>")).toBe("text");
    expect(sanitizeHtml("<!-- hidden --><b>x</b><!-- open")).toBe("<b>x</b>");
  });

  it("keeps entities as the composer produces them, without double escaping", () => {
    const out = sanitizeHtml("<p>a&nbsp;b &amp; c &lt;x&gt; d</p>");
    expect(out).not.toContain("&amp;nbsp;");
    expect(out).not.toContain("&amp;amp;");
    expect(out).not.toContain("&amp;lt;");
    expect(out).toBe("<p>a\u00a0b &amp; c &lt;x&gt; d</p>");
    // Applying it twice changes nothing (a draft is sanitized again when reopened).
    expect(sanitizeHtml(out)).toBe(out);
    expect(htmlToText(out)).toBe("a b & c <x> d");
  });

  it("handles pathological input in one pass: unclosed tags, quotes, deep nesting", () => {
    const hostile = [
      '<a "'.repeat(100_000),
      '<a href="'.repeat(50_000),
      "<".repeat(400_000),
      "<!--".repeat(100_000),
      "<script>".repeat(100_000),
      "<div>".repeat(100_000),
    ];
    for (const input of hostile) {
      const out = sanitizeHtml(input);
      expect(out).not.toMatch(/<a[ >]/);
      expect(out).not.toContain("<script");
      // Markup is capped: the output cannot grow past a small multiple of the cap.
      expect(out.length).toBeLessThan(MAX_MARKUP_OPENERS * 40);
      expect((out.match(/<div>/g) ?? []).length).toBeLessThanOrEqual(
        MAX_MARKUP_OPENERS,
      );
    }
  });

  it("keeps the signature class only on a div", () => {
    expect(sanitizeHtml('<div class="crm-signature">s</div>')).toBe(
      '<div class="crm-signature">s</div>',
    );
    expect(sanitizeHtml('<p class="crm-signature">s</p>')).toBe("<p>s</p>");
    expect(sanitizeHtml('<div class="other">s</div>')).toBe("<div>s</div>");
  });

  it("does not let a quote inside a tag swallow the rest of the text", () => {
    expect(sanitizeHtml('<a href="x>click</a><b>safe</b>')).not.toContain("<a");
  });

  it("builds a text alternative with lists, quotes and link targets", () => {
    const text = htmlToText(
      sanitizeHtml(
        '<p>Hello</p><blockquote><p>quoted</p></blockquote><ul><li>a</li><li>b</li></ul><a href="https://example.test">site</a>',
      ),
    );
    expect(text).toBe("Hello\n> quoted\n- a\n- b\nsite (https://example.test)");
  });

  it("turns plain text into escaped HTML with line breaks", () => {
    expect(textToHtml("a <b>\nc & d")).toBe("a &lt;b&gt;<br>c &amp; d");
  });

  it("adds the signature once, however many times it is applied", () => {
    const once = withSignature("<p>x</p>", "<p>Sig</p><script>1</script>");
    expect(once).toBe(
      '<p>x</p><div class="crm-signature">-- <br><p>Sig</p></div>',
    );
    expect(withSignature(once, "<p>Sig</p>")).toBe(once);
    expect(withSignature("<p>x</p>", "  ")).toBe("<p>x</p>");
  });
});

describe("addresses and recipients", () => {
  it("accepts ordinary addresses and refuses malformed ones", () => {
    for (const ok of ["a@example.test", "first.last+tag@sub.example.test"]) {
      expect(isValidAddress(ok), ok).toBe(true);
    }
    for (const bad of [
      "",
      "no-at",
      "a@",
      "@example.test",
      "a b@example.test",
      "a@example",
      ".a@example.test",
      "a..b@example.test",
      "a@-example.test",
      "a@example.test\r\nBcc: x@example.test",
      "<a@example.test>",
      `${"x".repeat(65)}@example.test`,
    ]) {
      expect(isValidAddress(bad), bad).toBe(false);
    }
  });

  it("refuses a line break in an address or a display name", () => {
    for (const to of [
      [{ email: "a@example.test\r\nBcc: x@example.test" }],
      [{ email: "a@example.test", name: "Eve\r\nBcc: x@example.test" }],
      [
        {
          email: "a@example.test",
          name: `Eve${String.fromCodePoint(0x2028)}`,
        },
      ],
    ]) {
      expect(() => checkRecipients({ to, cc: [], bcc: [] }, 100)).toThrow();
    }
  });

  it("counts To, Cc and Bcc together after removing duplicates", () => {
    const person = (n: number) => ({ email: `p${n}@example.test` });
    const lists = {
      to: [person(1), { email: "P1@example.test" }],
      cc: [person(2)],
      bcc: [person(3)],
    };
    expect(() => checkRecipients(lists, 3)).not.toThrow();
    expect(checkRecipients(lists, 3).to).toHaveLength(1);
    expect(() => checkRecipients(lists, 2)).toThrow(/at most 2/);
  });
});

const original = (extra: Partial<Original> = {}): Original => ({
  id: "m1",
  subject: "Quote",
  from: [{ name: "Zoe", email: "zoe@example.test" }],
  replyTo: [],
  to: [{ email: "a@example.test" }, { email: "carl@example.test" }],
  cc: [{ email: "dana@example.test" }, { email: "sales@example.test" }],
  date: "2026-11-20T10:00:00Z",
  messageId: "m1@zoe.test",
  references: ["root@zoe.test"],
  html: "<p>Hello</p>",
  attachments: [],
  ...extra,
});
const identities = [
  { id: "i1", name: "A", email: "a@example.test", signatureHtml: "" },
  { id: "i2", name: "Sales", email: "sales@example.test", signatureHtml: "" },
];

describe("reply context", () => {
  it("prefixes once: Re: for a reply, Tr: for a forward", () => {
    expect(prefixedSubject("Quote", "reply")).toBe("Re: Quote");
    expect(prefixedSubject("Re: Quote", "reply")).toBe("Re: Quote");
    expect(prefixedSubject("RE: Quote", "replyAll")).toBe("RE: Quote");
    expect(prefixedSubject("Quote", "forward")).toBe("Tr: Quote");
    expect(prefixedSubject("Fwd: Quote", "forward")).toBe("Fwd: Quote");
    expect(prefixedSubject("Re: Quote", "forward")).toBe("Tr: Quote");
  });

  it("threads on the original message id and keeps its references first", () => {
    expect(threadingHeaders(original())).toEqual({
      inReplyTo: ["m1@zoe.test"],
      references: ["root@zoe.test", "m1@zoe.test"],
    });
    expect(
      threadingHeaders(original({ messageId: null, references: [] })),
    ).toEqual({ inReplyTo: [], references: [] });
  });

  it("answers the sender, or the Reply-To when there is one", () => {
    expect(prefill(original(), "reply", identities).to).toEqual([
      { name: "Zoe", email: "zoe@example.test" },
    ]);
    const viaReplyTo = original({ replyTo: [{ email: "list@example.test" }] });
    expect(prefill(viaReplyTo, "reply", identities).to).toEqual([
      { email: "list@example.test" },
    ]);
  });

  it("answers everyone except ourselves, with no address twice", () => {
    const p = prefill(original(), "replyAll", identities);
    expect(p.to.map((r) => r.email)).toEqual([
      "zoe@example.test",
      "carl@example.test",
    ]);
    expect(p.cc.map((r) => r.email)).toEqual(["dana@example.test"]);
    expect(p.identityId).toBe("i1");
  });

  it("proposes the identity the message was addressed to", () => {
    const toSales = original({
      to: [{ email: "sales@example.test" }],
      cc: [],
    });
    expect(prefill(toSales, "reply", identities).identityId).toBe("i2");
  });

  it("forwards with no recipient and the original attachments", () => {
    const withFile = original({
      attachments: [
        { blobId: "b1", name: "q.pdf", type: "application/pdf", size: 3 },
      ],
    });
    const p = prefill(withFile, "forward", identities);
    expect(p).toMatchObject({ to: [], cc: [], subject: "Tr: Quote" });
    expect(p.attachments).toHaveLength(1);
    expect(prefill(withFile, "reply", identities).attachments).toEqual([]);
  });
});
