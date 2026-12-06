import type { MailItem, TimelineItem } from "./timelineApi";
import { buildRows, chronological, normalizeSubject } from "./timelineRows";

const mail = (id: string, ts: number, subject: string): MailItem => ({
  id,
  kind: "mail",
  ts,
  threadId: null,
  direction: "in",
  mailboxRole: "inbox",
  subject,
  hasAttachment: false,
  senderVerified: true,
});
const day = (d: number, h = 10) => new Date(2026, 11, d, h).getTime();

describe("normalizeSubject", () => {
  it("drops reply and forward prefixes and the case", () => {
    expect(normalizeSubject("  Re: TR : Fwd: Devis ")).toBe("devis");
  });
  it("keeps a subject that only contains the letters of a prefix", () => {
    expect(normalizeSubject("Ref: contrat")).toBe("ref: contrat");
  });
});

describe("chronological", () => {
  it("flattens newest-first pages into an oldest-first list without duplicates", () => {
    const newest = [mail("c", day(3), "x"), mail("b", day(2), "x")];
    const older = [mail("b", day(2), "x"), mail("a", day(1), "x")];
    const items = chronological([
      { items: newest, nextCursor: "n" },
      { items: older, nextCursor: null },
    ]);
    expect(items.map((i) => i.id)).toEqual(["a", "b", "c"]);
  });
});

describe("buildRows", () => {
  it("marks the first item of each day", () => {
    const rows = buildRows([
      mail("a", day(1, 9), "S"),
      mail("b", day(1, 17), "S"),
      mail("c", day(2, 8), "S"),
    ]);
    expect(rows.map((r) => r.showDay)).toEqual([true, false, true]);
  });

  it("shows the subject on the first mail and only when it changes", () => {
    const rows = buildRows([
      mail("a", day(1), "Devis"),
      mail("b", day(1, 11), "Re: Devis"),
      mail("c", day(1, 12), "Facture"),
      mail("d", day(1, 13), ""),
      mail("e", day(1, 14), "Facture"),
    ]);
    expect(rows.map((r) => r.showSubject)).toEqual([
      true,
      false,
      true,
      false,
      false,
    ]);
  });

  it("never shows a subject heading for a non-mail item", () => {
    const task: TimelineItem = { id: "1", kind: "task", ts: day(1) };
    expect(buildRows([task])[0].showSubject).toBe(false);
  });
});
