import type { Recipient } from "./composeApi";

const ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

/** "Name <a@b.c>" or "a@b.c"; null when it is not an address. */
export function parseAddress(text: string): Recipient | null {
  const trimmed = text.trim();
  const angle = /^(.*?)\s*<([^<>]+)>$/.exec(trimmed);
  const email = (angle ? angle[2] : trimmed)!.trim();
  if (!ADDRESS.test(email)) return null;
  const name = angle?.[1]?.replace(/^"|"$/g, "").trim();
  return name ? { name, email } : { email };
}
