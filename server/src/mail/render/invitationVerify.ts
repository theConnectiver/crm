// Is this invitation really from who it claims? `verified` is true only when
// the sender address matches the calendar's own claim AND the receiving server
// reported DMARC, or aligned DKIM, as passed by our own server for that same domain. Anything else is false:
// INT-3 never inserts automatically then, the card shows a warning.

import type { Invitation } from "../../calendar/icsInbound.ts";

export type Verification = {
  verified: boolean;
  /** The From address is the organizer (REPLY and COUNTER: the one attendee). */
  senderMatches: boolean;
  /** DKIM/SPF passed and aligned with From; null when the server exposes no result. */
  authenticated: boolean | null;
};

const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1);

/** Same domain, or one a subdomain of the other (relaxed alignment). */
const aligned = (a: string, b: string) => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return (
    x !== "" &&
    y !== "" &&
    (x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`))
  );
};

/** Value of `key=` inside one result token (`header.d=example.com`). */
function property(token: string, key: string): string {
  for (const word of token.split(/\s+/, 30)) {
    if (word.toLowerCase().startsWith(`${key}=`)) {
      return word.slice(key.length + 1).replace(/[;"<>]/g, "");
    }
  }
  return "";
}

/** The authserv-id of a header: the token before the first `;`. */
const authservIdOf = (header: string) =>
  (header.split(";", 1)[0] ?? "").trim().split(/\s+/, 1)[0]!.toLowerCase();

/**
 * Judges ONE header: the topmost Authentication-Results, the one our own server
 * wrote last. Its authserv-id must equal our hostname exactly; a header of a
 * relay or one forged lower in the message is never read. It authenticates when
 * `dmarc=pass`, or `dkim=pass` aligned with the From domain.
 * null: nothing exposed; false: not ours or no pass.
 */
export function authenticatedFor(
  topmost: string | null,
  fromDomain: string,
  ourAuthservId: string | null,
): boolean | null {
  if (topmost === null || topmost.trim() === "") return null;
  if (!ourAuthservId || authservIdOf(topmost) !== ourAuthservId.toLowerCase()) {
    return false;
  }
  for (const token of topmost.slice(0, 4000).split(";", 20).slice(1)) {
    const t = token.trim();
    if (/^dmarc\s*=\s*pass\b/i.test(t)) return true;
    if (
      /^dkim\s*=\s*pass\b/i.test(t) &&
      aligned(property(t, "header.d"), fromDomain)
    ) {
      return true;
    }
  }
  return false;
}

export function verifyInvitation(
  invitation: Pick<Invitation, "method" | "organizer" | "attendees">,
  from: readonly string[],
  topmostAuthenticationResults: string | null,
  ourAuthservId: string | null,
): Verification {
  const senders = [...new Set(from.map((f) => f.trim().toLowerCase()))];
  const sender = senders.length === 1 ? senders[0]! : "";
  const reply =
    invitation.method === "REPLY" || invitation.method === "COUNTER";
  const claimed = reply
    ? invitation.attendees.length === 1
      ? invitation.attendees[0]!.email
      : ""
    : (invitation.organizer?.email ?? "");
  const senderMatches = sender !== "" && claimed === sender;
  const authenticated =
    sender === ""
      ? null
      : authenticatedFor(
          topmostAuthenticationResults,
          domainOf(sender),
          ourAuthservId,
        );
  return {
    verified: senderMatches && authenticated === true,
    senderMatches,
    authenticated,
  };
}
