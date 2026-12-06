import DOMPurify from "dompurify";
import { HttpError } from "ra-core";
import { describe, expect, it } from "vitest";
import { issueOf } from "./composeErrors";
import { parseAddress } from "./parseAddress";
import { quotedBody } from "./quote";

const limits = {
  attachmentMaxBytes: 25 * 1024 * 1024,
  maxRecipients: 100,
  maxAttachments: 20,
};

describe("parseAddress", () => {
  it("reads a bare address and a named one", () => {
    expect(parseAddress("a@b.test")).toEqual({ email: "a@b.test" });
    expect(parseAddress('"Ann Lee" <ann@b.test>')).toEqual({
      name: "Ann Lee",
      email: "ann@b.test",
    });
  });

  it("refuses text that is not an address", () => {
    for (const bad of ["", "ann", "a@b", "a b@c.test", "a@b.test, c@d.test"]) {
      expect(parseAddress(bad), bad).toBeNull();
    }
  });

  it("refuses what the server refuses: consecutive dots, non-ASCII, quotes", () => {
    for (const bad of [
      "a..b@x.test",
      "a.@x.test",
      "a@x..test",
      "josé@x.test",
      "a@exämple.test",
      '"ann lee"@x.test',
    ]) {
      expect(parseAddress(bad), bad).toBeNull();
    }
  });
});

describe("issueOf", () => {
  it("maps the server's refusals to the texts the screen shows", () => {
    const cases: [HttpError, string][] = [
      [new HttpError("Attachment larger than 25 MB.", 413), "too_large"],
      [new HttpError("The message is too large.", 413), "message_too_large"],
      [
        new HttpError("You cannot send from this address.", 403),
        "forbidden_sender",
      ],
      [
        new HttpError("Too many recipients: at most 100 per message.", 400),
        "too_many_recipients",
      ],
      [new HttpError("Add at least one recipient.", 400), "no_recipient"],
      [new HttpError("Invalid Cc address.", 400), "invalid_address"],
      [new HttpError("This mailbox has no Sent folder.", 409), "no_folder"],
      [new HttpError("boom", 502), "generic"],
    ];
    for (const [error, key] of cases) {
      expect(issueOf(error, limits).key, error.message).toBe(key);
    }
    expect(
      issueOf(new HttpError("Attachment larger than 25 MB.", 413), limits)
        .params,
    ).toEqual({ max: 25 });
  });
});

describe("quotedBody", () => {
  const say = (key: string, params?: Record<string, unknown>) =>
    `${key}:${params?.author ?? ""}`;
  const base = {
    mode: "reply" as const,
    identityId: null,
    to: [],
    cc: [],
    subject: "Re: x",
    quoteHtml: "<p>Original</p>",
    quoteAuthor: "Zoe <script>",
    quoteDate: null,
    attachments: [],
  };

  it("leaves a line to write in, a heading with the author escaped, and the original quoted", () => {
    expect(quotedBody(base, say, "fr")).toBe(
      "<p><br></p><p>reply:Zoe &lt;script&gt;</p><blockquote><p>Original</p></blockquote>",
    );
  });

  it("heads a forward with who wrote it", () => {
    expect(quotedBody({ ...base, mode: "forward" }, say, "fr")).toContain(
      "forward:<br>forward_from:Zoe &lt;script&gt;",
    );
  });

  it("keeps tables and lists of the original inside the quote, through the editor's sanitizer", () => {
    const original =
      "<table><tbody><tr><td>Qty</td><td>3</td></tr></tbody></table><ul><li>one</li><li>two</li></ul><ol><li>first</li></ol>";

    const html = quotedBody({ ...base, quoteHtml: original }, say, "fr");
    const loaded = DOMPurify.sanitize(html, { FORBID_ATTR: ["style"] });
    const quote = new DOMParser()
      .parseFromString(loaded, "text/html")
      .querySelector("blockquote");

    expect(quote?.querySelectorAll("table td")).toHaveLength(2);
    expect(quote?.querySelectorAll("ul > li")).toHaveLength(2);
    expect(quote?.querySelectorAll("ol > li")).toHaveLength(1);
  });
});
