import type { Db } from "../db/open.ts";

const JSON_COLUMNS = [
  "company",
  "contact",
  "deal",
  "contact_note",
  "deal_note",
];

type Json = Record<string, unknown> | null;
export type ActivityRow = {
  id: string;
  type: string;
  date: string | null;
  company_id: number | null;
  sales_id: number | null;
  company: Json;
  contact: Json;
  deal: Json;
  contact_note: Json;
  deal_note: Json;
};

export type ActivityQuery = {
  company_id?: number | undefined;
  /** Only these row types (an OAuth token limited to some read scopes). */
  types?: readonly string[] | undefined;
  limit: number;
  offset: number;
};

/** Rows of the activity_log view, newest first, JSON columns decoded. */
export function listActivity(
  db: Db,
  { company_id, types, limit, offset }: ActivityQuery,
): ActivityRow[] {
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (company_id !== undefined) {
    conditions.push("company_id = ?");
    params.push(company_id);
  }
  if (types !== undefined) {
    conditions.push(
      types.length === 0 ? "0" : `type in (${types.map(() => "?").join(", ")})`,
    );
    params.push(...types);
  }
  const where = conditions.length ? `where ${conditions.join(" and ")}` : "";
  const rows = db
    .prepare(
      `select * from activity_log ${where} order by date desc, id desc limit ? offset ?`,
    )
    .all(...params, limit, offset) as ActivityRow[];
  return rows.map((row) => {
    const out = { ...row } as Record<string, unknown>;
    for (const column of JSON_COLUMNS) {
      const value = out[column];
      out[column] = typeof value === "string" ? JSON.parse(value) : null;
    }
    return out as ActivityRow;
  });
}
