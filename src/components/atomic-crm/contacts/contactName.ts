import type { Contact } from "../types";
import type { Sender } from "./useUnknownSenders";

export const fullName = (c: Pick<Contact, "first_name" | "last_name">) =>
  [c.first_name, c.last_name].filter(Boolean).join(" ") || "-";

/** Up to two capital letters for the round avatar. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((part) => /\p{L}/u.test(part))
    .slice(0, 2)
    .map((part) => Array.from(part)[0]!.toUpperCase())
    .join("") || "?";

/** "Jane van Doe" -> first "Jane van", last "Doe"; no name -> the address' local part. */
export const splitSenderName = (sender: Sender) => {
  const name = (sender.name ?? "").trim();
  if (!name) return { first_name: "", last_name: sender.email.split("@")[0]! };
  const parts = name.split(/\s+/);
  const last_name = parts.pop()!;
  return { first_name: parts.join(" "), last_name };
};
