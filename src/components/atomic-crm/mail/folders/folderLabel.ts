import type { Mailbox } from "../mailbox-switch/mailApi";

type Folder = Pick<Mailbox, "name" | "role"> & { depth?: number };

const ROLES = new Set(["inbox", "drafts", "sent", "archive", "junk", "trash"]);

/** Names servers commonly give to system folders that carry no JMAP role. */
const KNOWN_NAMES: Record<string, string> = {
  trash: "trash",
  "deleted items": "trash",
  "deleted messages": "trash",
  junk: "junk",
  spam: "junk",
  sent: "sent",
  "sent items": "sent",
  "sent messages": "sent",
  drafts: "drafts",
  archive: "archive",
  archives: "archive",
};

export const roleOf = (folder: Folder): string | null => {
  if (folder.role && ROLES.has(folder.role)) return folder.role;
  if (folder.role || (folder.depth ?? 0) > 0) return null;
  return KNOWN_NAMES[folder.name.trim().toLowerCase()] ?? null;
};

/**
 * The name shown for a folder: system folders are named by their JMAP role
 * (Réception, Envoyés, Brouillons, Corbeille, Pourriel), in the language of the
 * interface, whatever name the server stores. A top-level folder without a role
 * but with a well-known name (Trash, Sent, Drafts, Junk, Archive...) is named
 * the same way; when a folder of that role exists too, the original name is
 * kept in brackets so two folders never share a label. Other folders keep their
 * own name. `all` is the list the folder belongs to.
 */
export const folderLabel = (
  folder: Folder,
  translate: (key: string) => string,
  all: readonly Folder[] = [],
): string => {
  const role = roleOf(folder);
  if (!role) return folder.name;
  const label = translate(`crm.mail.roles.${role}`);
  const duplicate =
    !(folder.role && ROLES.has(folder.role)) &&
    all.some((other) => other.role === role);
  return duplicate ? `${label} (${folder.name})` : label;
};
