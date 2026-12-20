import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import type { RecordData } from "./service.ts";

type Parent = {
  column: string;
  table: string;
  /** Entity whose READ scope decides what the caller may link to. */
  entity: string;
  many?: boolean;
};

/** Foreign keys to a scoped parent, per child entity. */
const PARENTS: Record<string, readonly Parent[]> = {
  contacts: [{ column: "company_id", table: "companies", entity: "companies" }],
  contact_notes: [
    { column: "contact_id", table: "contact_refs", entity: "contacts" },
  ],
  company_notes: [
    { column: "company_id", table: "companies", entity: "companies" },
  ],
  tasks: [{ column: "contact_id", table: "contact_refs", entity: "contacts" }],
  deals: [
    { column: "company_id", table: "companies", entity: "companies" },
    {
      column: "contact_ids",
      table: "contact_refs",
      entity: "contacts",
      many: true,
    },
  ],
  deal_notes: [{ column: "deal_id", table: "deals", entity: "deals" }],
};

/** A parent the caller cannot see answers 404, like a missing one (no existence leak). */
export function requireParentInScope(
  db: Db,
  table: string,
  id: unknown,
  owners: readonly number[],
): void {
  const row =
    typeof id === "number"
      ? (db.prepare(`select owner_id from ${table} where id = ?`).get(id) as
          { owner_id: number | null } | undefined)
      : undefined;
  if (!row || row.owner_id === null || !owners.includes(row.owner_id)) {
    throw new HttpError(404, "Record not found");
  }
}

/**
 * A role limited to own or team rows may only point a record at parents it can
 * READ (the parent's read scope, not the write scope of the child). On update, only a foreign key the payload changes is checked, so an
 * unrelated edit of a row that already points elsewhere keeps working.
 */
export function requireParentsInScope(
  db: Db,
  entityName: string,
  payload: unknown,
  readOwners: (entity: string) => readonly number[] | null | undefined,
  current: RecordData | undefined,
): void {
  const data = (payload ?? {}) as Record<string, unknown>;
  for (const { column, table, entity, many } of PARENTS[entityName] ?? []) {
    const value = data[column];
    if (value === undefined || value === null) continue;
    if (current && JSON.stringify(current[column]) === JSON.stringify(value)) {
      continue;
    }
    const owners = readOwners(entity);
    if (owners === null) continue;
    // undefined: the role grants no read on the parent at all.
    if (owners === undefined) throw new HttpError(404, "Record not found");
    const ids = many && Array.isArray(value) ? value : [value];
    for (const id of ids) requireParentInScope(db, table, id, owners);
  }
}
