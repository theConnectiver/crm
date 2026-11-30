// Recipient autocomplete: contacts of the shared address book (C4/C3), read
// from the CRM's mirror. Three letters at least; a match on the name or on an
// address. One suggestion per address.

import type { Db } from "../../db/open.ts";
import { isValidAddress, type Recipient } from "./addresses.ts";

export const MIN_QUERY = 3;
export const MAX_SUGGESTIONS = 10;

export type Suggestion = Recipient & { contactId: number };

type Row = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  email: string;
};

/** LIKE pattern for a literal word: the wildcards of the caller are plain characters. */
const like = (word: string) => `%${word.replace(/[\\%_]/g, "\\$&")}%`;

export function suggestRecipients(db: Db, query: string): Suggestion[] {
  const words = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== "")
    .slice(0, 4);
  if (words.join("").length < MIN_QUERY) return [];
  const matches = words
    .map(
      () =>
        `(lower(concat_ws(' ', c.first_name, c.last_name)) like ? escape '\\' or lower(json_extract(e.value, '$.email')) like ? escape '\\')`,
    )
    .join(" and ");
  const params = words.flatMap((w) => [like(w), like(w)]);
  const rows = db
    .prepare(
      `select c.id, c.first_name, c.last_name, json_extract(e.value, '$.email') as email
         from contact_refs c, json_each(coalesce(c.email_jsonb, '[]')) e
        where json_extract(e.value, '$.email') is not null and ${matches}
        order by c.last_name, c.first_name, c.id
        limit ?`,
    )
    .all(...params, MAX_SUGGESTIONS * 3) as Row[];
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const row of rows) {
    const email = String(row.email).trim();
    const key = email.toLowerCase();
    if (!isValidAddress(email) || seen.has(key)) continue;
    seen.add(key);
    const name = [row.first_name, row.last_name]
      .filter(Boolean)
      .join(" ")
      .trim();
    out.push(
      name ? { contactId: row.id, name, email } : { contactId: row.id, email },
    );
    if (out.length === MAX_SUGGESTIONS) break;
  }
  return out;
}
