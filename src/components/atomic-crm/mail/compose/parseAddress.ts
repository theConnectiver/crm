import type { Recipient } from "./composeApi";

// Mirrors `isValidAddress` in server/src/mail/submit/addresses.ts: the server
// refuses anything else with a 400, so the composer refuses it inline first.
// Keep the two rules in step.
const LOCAL =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN =
  /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

export function isServerAddress(address: string): boolean {
  if (address.length > 254) return false;
  const at = address.lastIndexOf("@");
  if (at < 1) return false;
  const local = address.slice(0, at);
  const domain = address.slice(at + 1);
  return local.length <= 64 && LOCAL.test(local) && DOMAIN.test(domain);
}

/** "Name <a@b.c>" or "a@b.c"; null when it is not an address. */
export function parseAddress(text: string): Recipient | null {
  const trimmed = text.trim();
  const angle = /^(.*?)\s*<([^<>]+)>$/.exec(trimmed);
  const email = (angle ? angle[2] : trimmed)!.trim();
  if (!isServerAddress(email)) return null;
  const name = angle?.[1]?.replace(/^"|"$/g, "").trim();
  return name ? { name, email } : { email };
}
