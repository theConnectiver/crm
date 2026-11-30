// Checks on what a composer sends: addresses, names, header text and the
// recipient count. A header value never carries a line break (header
// injection), and an address is plain ASCII `local@domain`.

import { HttpError } from "../../errors.ts";

export type Recipient = { name?: string | undefined; email: string };

const LOCAL =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN =
  /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
/** C0 and C1 controls, DEL, and the Unicode line and paragraph separators. */
export function hasControl(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (
      code <= 0x1f ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x2028 ||
      code === 0x2029
    ) {
      return true;
    }
  }
  return false;
}

export function isValidAddress(address: string): boolean {
  if (address.length > 254) return false;
  const at = address.lastIndexOf("@");
  if (at < 1) return false;
  const local = address.slice(0, at);
  const domain = address.slice(at + 1);
  return local.length <= 64 && LOCAL.test(local) && DOMAIN.test(domain);
}

/** Throws a 400 when the text could break out of a header. */
export function assertHeaderText(value: string, label: string): void {
  if (hasControl(value)) {
    throw new HttpError(400, `${label} cannot contain line breaks.`);
  }
}

export type Recipients = { to: Recipient[]; cc: Recipient[]; bcc: Recipient[] };

/** Trim, validate and de-duplicate (case-insensitive) every list; the count spans the three lists. */
export function checkRecipients(
  lists: Recipients,
  maxRecipients: number,
): Recipients {
  const seen = new Set<string>();
  const clean = (label: string, list: Recipient[]): Recipient[] => {
    const out: Recipient[] = [];
    for (const item of list) {
      // Checked before trimming: trim() would hide a trailing line break.
      assertHeaderText(item.email, "An address");
      const email = item.email.trim();
      if (!isValidAddress(email)) {
        throw new HttpError(400, `Invalid ${label} address.`);
      }
      if (item.name !== undefined) assertHeaderText(item.name, "A name");
      const name = item.name?.trim();
      const key = email.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(name ? { name, email } : { email });
    }
    return out;
  };
  const checked = {
    to: clean("To", lists.to),
    cc: clean("Cc", lists.cc),
    bcc: clean("Bcc", lists.bcc),
  };
  if (seen.size > maxRecipients) {
    throw new HttpError(
      400,
      `Too many recipients: at most ${maxRecipients} per message.`,
    );
  }
  return checked;
}

export const recipientCount = (lists: Recipients): number =>
  lists.to.length + lists.cc.length + lists.bcc.length;
