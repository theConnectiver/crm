import { describe, expect, it } from "vitest";
import { buildDocument } from "../src/mail/render/document.ts";

describe("mail reader document CSS", () => {
  it("wraps long words with break-word, never anywhere", () => {
    const doc = buildDocument("<p>x</p>", { allowRemoteImages: false });
    expect(doc).toContain("overflow-wrap:break-word");
    expect(doc).not.toContain("overflow-wrap:anywhere");
  });
});
