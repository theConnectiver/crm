import { Folder, Inbox } from "lucide-react";
import { ACTION_ICONS } from "../../misc/actionIcons";
import { folderIcon } from "./folderIcon";

describe("folderIcon", () => {
  it("draws the inbox icon for the inbox role", () => {
    expect(folderIcon({ name: "Whatever", role: "inbox", depth: 0 })).toBe(
      Inbox,
    );
  });
  it("recognises a trash folder by its usual name", () => {
    expect(folderIcon({ name: "Deleted Items", role: null, depth: 0 })).toBe(
      ACTION_ICONS.trash,
    );
  });
  it("falls back to a plain folder for a custom folder", () => {
    expect(folderIcon({ name: "Clients", role: null, depth: 0 })).toBe(Folder);
  });
});
