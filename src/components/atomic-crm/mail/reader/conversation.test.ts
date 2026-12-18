import { describe, expect, it } from "vitest";
import { isOwn } from "./conversation";
import { splitHtmlQuote, splitTextQuote } from "./quoteSplit";

describe("isOwn", () => {
  const identities = [{ email: "Me@Example.test" }];

  it("recognises our identity whatever the case", () => {
    expect(isOwn([{ name: null, email: "me@example.TEST" }], identities)).toBe(
      true,
    );
  });

  it("is false for another sender or no sender", () => {
    expect(
      isOwn([{ name: "Zoe", email: "zoe@example.test" }], identities),
    ).toBe(false);
    expect(isOwn([], identities)).toBe(false);
  });
});

describe("splitTextQuote", () => {
  it("splits at an English attribution line", () => {
    const r = splitTextQuote(
      "Thanks!\n\nOn Mon, 7 Dec 2026 at 10:00, Zoe <z@x.test> wrote:\n> hello\n> there",
    );
    expect(r.body).toBe("Thanks!");
    expect(r.quoted).toContain("> hello");
  });

  it("splits at a French attribution wrapped over two lines", () => {
    const r = splitTextQuote(
      "Merci\n\nLe lun. 7 déc. 2026 à 10:00, Zoé <z@x.test>\na écrit :\n> bonjour",
    );
    expect(r.body).toBe("Merci");
    expect(r.quoted).toContain("> bonjour");
  });

  it("splits a trailing > block without attribution", () => {
    const r = splitTextQuote("Yes\n> old\n> older\n");
    expect(r).toEqual({ body: "Yes", quoted: "> old\n> older" });
  });

  it("keeps an inline > block that is followed by new text", () => {
    const text = "> point one\nagreed\n";
    expect(splitTextQuote(text)).toEqual({ body: text, quoted: "" });
  });

  it("returns the whole text when nothing is quoted", () => {
    expect(splitTextQuote("Just a note")).toEqual({
      body: "Just a note",
      quoted: "",
    });
  });
});

describe("splitHtmlQuote", () => {
  it("moves a gmail_quote block to the history", () => {
    const r = splitHtmlQuote(
      '<div>New text</div><div class="gmail_quote"><div>On Mon, Zoe wrote:</div><blockquote>old</blockquote></div>',
    );
    expect(r.body).toContain("New text");
    expect(r.body).not.toContain("old");
    expect(r.quoted).toContain("old");
  });

  it("moves a nested blockquote and what follows it", () => {
    const r = splitHtmlQuote(
      "<div><p>Hi</p><blockquote>quoted</blockquote><p>signature</p></div>",
    );
    expect(r.body).toContain("Hi");
    expect(r.body).not.toContain("quoted");
    expect(r.quoted).toContain("quoted");
    expect(r.quoted).toContain("signature");
  });

  it("returns the document untouched when there is no quote", () => {
    const html = "<p>Only new</p>";
    expect(splitHtmlQuote(html)).toEqual({ body: html, quoted: "" });
  });
});
