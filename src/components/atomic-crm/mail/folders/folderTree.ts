import type { Mailbox } from "../mailbox-switch/mailApi";

export type FolderNode = Mailbox & { depth: number };

const ROLE_ORDER = ["inbox", "drafts", "sent", "archive", "junk", "trash"];

const rank = (box: Mailbox): number => {
  const at = box.role ? ROLE_ORDER.indexOf(box.role) : -1;
  return at === -1 ? ROLE_ORDER.length : at;
};

const byOrder = (a: Mailbox, b: Mailbox) =>
  rank(a) - rank(b) ||
  a.sortOrder - b.sortOrder ||
  a.name.localeCompare(b.name);

/** The folders as one list in display order: system folders first, children under their parent. */
export function flattenFolders(boxes: readonly Mailbox[]): FolderNode[] {
  const ids = new Set(boxes.map((b) => b.id));
  const children = new Map<string | null, Mailbox[]>();
  for (const box of boxes) {
    // A folder whose parent is unknown is shown at the top level.
    const key =
      box.parentId !== null && ids.has(box.parentId) ? box.parentId : null;
    children.set(key, [...(children.get(key) ?? []), box]);
  }
  const out: FolderNode[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const box of [...(children.get(parent) ?? [])].sort(byOrder)) {
      if (seen.has(box.id)) continue;
      seen.add(box.id);
      out.push({ ...box, depth });
      walk(box.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** The folder to open first: the inbox, else the first one. */
export const defaultFolder = (boxes: readonly Mailbox[]): Mailbox | undefined =>
  boxes.find((b) => b.role === "inbox") ?? flattenFolders(boxes)[0];
