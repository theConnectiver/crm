import { describe, expect, it } from "vitest";
import type { Mailbox } from "../mailbox-switch/mailApi";
import { flattenFolders } from "./folderTree";

const box = (
  id: string,
  name: string,
  role: string | null,
  extra: Partial<Mailbox> = {},
): Mailbox => ({
  id,
  name,
  role,
  parentId: null,
  sortOrder: 1,
  totalEmails: 0,
  unreadEmails: 0,
  isSubscribed: true,
  ...extra,
});

describe("flattenFolders system duplicates", () => {
  it("shows the trash once when a role-less Trash folder sits next to the real one", () => {
    const names = flattenFolders([
      box("t", "Deleted", "trash"),
      box("x", "Trash", null),
    ]).map((f) => f.id);

    expect(names).toEqual(["t"]);
  });

  it("keeps the extra folder when it holds messages, under its own name", () => {
    const ids = flattenFolders([
      box("t", "Deleted", "trash"),
      box("x", "Trash", null, { totalEmails: 4 }),
    ]).map((f) => f.id);

    expect(ids).toEqual(["t", "x"]);
  });

  it("keeps a role-less Trash when no folder has the trash role", () => {
    const ids = flattenFolders([
      box("i", "Inbox", "inbox"),
      box("x", "Trash", null),
    ]).map((f) => f.id);

    expect(ids).toEqual(["i", "x"]);
  });
});
