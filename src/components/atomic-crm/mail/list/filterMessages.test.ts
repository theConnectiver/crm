import type { MailMessage } from "../mailbox-switch/mailApi";
import { filterMessages, NO_FILTERS } from "./filterMessages";

const msg = (id: string, extra: Partial<MailMessage> = {}): MailMessage => ({
  id,
  threadId: null,
  mailboxIds: { inbox: true },
  keywords: {},
  from: [{ name: "Ada Lovelace", email: "ada@analytical.example" }],
  subject: `Subject ${id}`,
  preview: "",
  receivedAt: null,
  size: 1,
  hasAttachment: false,
  ...extra,
});

describe("filterMessages", () => {
  const all = [
    msg("a", { keywords: { $seen: true } }),
    msg("b", {
      hasAttachment: true,
      from: [{ name: null, email: "grace@navy.example" }],
    }),
    msg("c", { subject: "Quarterly invoice" }),
  ];

  it("keeps every message when no filter is active", () => {
    expect(filterMessages(all, NO_FILTERS)).toHaveLength(3);
  });

  it("keeps only unread messages when asked", () => {
    const ids = filterMessages(all, { ...NO_FILTERS, unreadOnly: true }).map(
      (m) => m.id,
    );
    expect(ids).toEqual(["b", "c"]);
  });

  it("matches the sender by name or address, ignoring case", () => {
    const byName = filterMessages(all, { ...NO_FILTERS, from: "LOVELACE" });
    const byAddress = filterMessages(all, { ...NO_FILTERS, from: "navy" });

    expect(byName.map((m) => m.id)).toEqual(["a", "c"]);
    expect(byAddress.map((m) => m.id)).toEqual(["b"]);
  });

  it("matches words of the subject and requires an attachment when asked", () => {
    const bySubject = filterMessages(all, {
      ...NO_FILTERS,
      subject: "invoice",
    });
    const withFile = filterMessages(all, {
      ...NO_FILTERS,
      withAttachment: true,
    });

    expect(bySubject.map((m) => m.id)).toEqual(["c"]);
    expect(withFile.map((m) => m.id)).toEqual(["b"]);
  });

  it("combines the filters, a message must pass all of them", () => {
    const result = filterMessages(all, {
      unreadOnly: true,
      from: "ada",
      subject: "",
      withAttachment: true,
    });

    expect(result).toEqual([]);
  });
});
