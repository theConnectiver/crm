import type { Mailbox } from "../mailbox-switch/mailApi";

const ROLES = new Set(["inbox", "drafts", "sent", "archive", "junk", "trash"]);

/**
 * The name shown for a folder: system folders are named by their JMAP role
 * (Réception, Envoyés, Brouillons, Corbeille, Pourriel), in the language of the
 * interface, whatever name the server stores. Other folders keep their own name.
 */
export const folderLabel = (
  folder: Pick<Mailbox, "name" | "role">,
  translate: (key: string) => string,
): string =>
  folder.role && ROLES.has(folder.role)
    ? translate(`crm.mail.roles.${folder.role}`)
    : folder.name;
