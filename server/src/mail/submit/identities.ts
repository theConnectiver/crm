// The addresses an account may send from: its JMAP identities (`Identity/get`
// on the account of the URL). A message is always sent from one of them; the
// composer never names a free `from`. The super-admin working on another
// mailbox gets that mailbox's identities.

import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import { JmapProtocolError } from "../../stalwart/errors.ts";
import { HttpError } from "../../errors.ts";
import { isValidAddress } from "./addresses.ts";
import { sanitizeHtml, textToHtml } from "./sanitize.ts";

export type MailIdentity = {
  id: string;
  name: string;
  email: string;
  /** Signature as sanitized HTML (the text form is turned into HTML). */
  signatureHtml: string;
};

const str = (v: unknown): string => (typeof v === "string" ? v : "");

export async function listIdentities(
  admin: StalwartAdminClient,
  accountId: string,
): Promise<MailIdentity[]> {
  const answer = await admin.submission("Identity/get", {
    accountId,
    ids: null,
  });
  if (!Array.isArray(answer.list)) {
    throw new JmapProtocolError("Invalid JMAP answer: Identity/get list");
  }
  return (answer.list as Record<string, unknown>[]).flatMap((raw) => {
    const id = str(raw.id);
    const email = str(raw.email).trim();
    // A wildcard or malformed identity cannot be a sender address.
    if (id === "" || !isValidAddress(email)) return [];
    const html = str(raw.htmlSignature);
    const text = str(raw.textSignature);
    return [
      {
        id,
        name: str(raw.name),
        email,
        signatureHtml:
          html.trim() !== "" ? sanitizeHtml(html) : textToHtml(text),
      },
    ];
  });
}

/** The identity of this account with this id; any other id is a refusal, never a fallback. */
export async function requireIdentity(
  admin: StalwartAdminClient,
  accountId: string,
  identityId: string,
): Promise<MailIdentity> {
  const found = (await listIdentities(admin, accountId)).find(
    (i) => i.id === identityId,
  );
  if (!found) {
    throw new HttpError(403, "You cannot send from this address.");
  }
  return found;
}
