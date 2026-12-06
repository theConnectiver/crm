import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import { mailScope } from "../mail/index/mailScope.ts";
import { prefixedSubject } from "../mail/submit/original.ts";
import { headerSafe } from "./send.ts";

// What the hub composer needs before the first keystroke (HUB-19): the
// contact's addresses, the one used last first, and the subject of the last
// exchange. Read from the caller's own index only; no body.

export type ComposeContext = {
  addresses: {
    address: string;
    kind: string;
    isPrimary: boolean;
    /** Time of the newest message of the caller with this address, or null. */
    lastAt: number | null;
  }[];
  /** "Re: <last subject>", or "" when nothing was exchanged yet. */
  subject: string;
  /** The newest message with the contact: what a send threads on. */
  replyToEmailId: string | null;
};

export function composeContext(
  db: Db,
  userId: number,
  contactId: number,
): ComposeContext {
  if (!db.prepare("select 1 from contact_refs where id = ?").get(contactId)) {
    throw new HttpError(404, "Not found.");
  }
  const rows = db
    .prepare(
      "select address_norm, kind, is_primary from contact_addresses where contact_id = ?",
    )
    .all(contactId) as {
    address_norm: string;
    kind: string;
    is_primary: number;
  }[];
  const scope = mailScope(db);
  const addresses = rows
    .map((r) => ({
      address: r.address_norm,
      kind: r.kind,
      isPrimary: r.is_primary === 1,
      lastAt: scope.getCorrespondent(userId, r.address_norm)?.lastAt ?? null,
    }))
    // Last used first, then the primary one, then alphabetical.
    .sort(
      (a, b) =>
        (b.lastAt ?? -1) - (a.lastAt ?? -1) ||
        Number(b.isPrimary) - Number(a.isPrimary) ||
        a.address.localeCompare(b.address),
    );
  const [last] = scope.timelineByAddresses(
    userId,
    addresses.map((a) => a.address),
    null,
    1,
  );
  const base = last ? headerSafe(last.subject) : "";
  return {
    addresses,
    subject: base === "" ? "" : prefixedSubject(base, "reply"),
    replyToEmailId: last?.emailId ?? null,
  };
}
