import { domainToASCII } from "node:url";
import type { Db } from "../db/open.ts";

// Contact addresses (HUB-1): `contact_addresses` is derived from
// `contact_refs.email_jsonb` and rebuilt wherever the mirror row is written.
// It is a lookup table, not an entity: it is absent from ENTITIES and exports.

export type EmailEntry = { email?: unknown; type?: unknown };

/**
 * Trim, lowercase and convert the domain to ASCII (IDN). Plus-tags and dots
 * are left alone. Returns "" for a value that is not an address.
 */
export function normalizeAddress(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const value = raw.trim().toLowerCase();
  const at = value.lastIndexOf("@");
  if (at < 1 || at === value.length - 1) return "";
  const domain = domainToASCII(value.slice(at + 1));
  return domain === "" ? "" : `${value.slice(0, at)}@${domain}`;
}

type Row = { address_norm: string; is_primary: number; kind: string };

/** The rows a contact's `email_jsonb` implies: first valid entry is primary, duplicates dropped. */
export function addressRows(emailJson: string | null): Row[] {
  let entries: unknown;
  try {
    entries = emailJson ? JSON.parse(emailJson) : [];
  } catch {
    return [];
  }
  if (!Array.isArray(entries)) return [];
  const rows = new Map<string, Row>();
  for (const entry of entries as EmailEntry[]) {
    const norm = normalizeAddress(entry?.email);
    if (norm === "" || rows.has(norm)) continue;
    rows.set(norm, {
      address_norm: norm,
      is_primary: rows.size === 0 ? 1 : 0,
      kind: typeof entry.type === "string" && entry.type ? entry.type : "Other",
    });
  }
  return [...rows.values()];
}

const key = (rows: Row[]): string =>
  JSON.stringify(
    [...rows]
      .sort((a, b) => a.address_norm.localeCompare(b.address_norm))
      .map((r) => [r.address_norm, r.is_primary, r.kind]),
  );

/** Replace a contact's addresses with those of `emailJson`. Call inside the transaction that wrote the row. */
export function rebuildAddresses(
  db: Db,
  contactId: number,
  emailJson: string | null,
): void {
  db.prepare("delete from contact_addresses where contact_id = ?").run(
    contactId,
  );
  const insert = db.prepare(
    "insert into contact_addresses (contact_id, address_norm, is_primary, kind) values (?, ?, ?, ?)",
  );
  for (const r of addressRows(emailJson)) {
    insert.run(contactId, r.address_norm, r.is_primary, r.kind);
  }
}

/** Contact ids whose stored addresses differ from what their `email_jsonb` implies. */
export function addressDrift(db: Db): Set<number> {
  const stored = new Map<number, Row[]>();
  for (const r of db
    .prepare(
      "select contact_id, address_norm, is_primary, kind from contact_addresses",
    )
    .all() as (Row & { contact_id: number })[]) {
    const list = stored.get(r.contact_id) ?? [];
    list.push(r);
    stored.set(r.contact_id, list);
  }
  const drift = new Set<number>();
  for (const c of db
    .prepare("select id, email_jsonb from contact_refs")
    .all() as { id: number; email_jsonb: string | null }[]) {
    if (key(addressRows(c.email_jsonb)) !== key(stored.get(c.id) ?? [])) {
      drift.add(c.id);
    }
  }
  return drift;
}

/** Move the loser's addresses to the survivor (merge). Existing ones stay; moved ones are not primary. */
export function moveAddresses(db: Db, loserId: number, winnerId: number): void {
  db.prepare(
    `insert or ignore into contact_addresses (contact_id, address_norm, is_primary, kind)
     select ?, address_norm, 0, kind from contact_addresses where contact_id = ?`,
  ).run(winnerId, loserId);
  db.prepare("delete from contact_addresses where contact_id = ?").run(loserId);
}

export type ResolvedAddress = {
  contactId: number;
  /** True when more than one contact holds the address. */
  ambiguous: boolean;
};

/** Address to contact. With several holders the oldest contact (lowest id) wins and `ambiguous` is set. */
export function resolveAddress(
  db: Db,
  address: string,
): ResolvedAddress | null {
  const norm = normalizeAddress(address);
  if (norm === "") return null;
  const ids = db
    .prepare(
      "select contact_id from contact_addresses where address_norm = ? order by contact_id",
    )
    .all(norm) as { contact_id: number }[];
  const first = ids[0];
  return first
    ? { contactId: first.contact_id, ambiguous: ids.length > 1 }
    : null;
}
