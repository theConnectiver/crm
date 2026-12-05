// Keyset pagination over (ts, kind, id), newest first: ts, then kind, then id,
// all descending. Each source query receives a Bound that is already narrowed
// to its own kind, so a SQL comparison on (ts, id) is enough.

export type Bound = {
  ts: number;
  id: string;
  /** Rows at exactly `ts`: all of them, none, or only those with a smaller id. */
  tie: "all" | "none" | "id";
};

/** Epoch milliseconds of an ISO text column (0 when null or unparsable). */
export const msOf = (column: string): string =>
  `coalesce(cast(round((julianday(${column}) - 2440587.5) * 86400000) as integer), 0)`;

/** SQL condition and parameters for a bound on `ts` and `id` expressions. */
export function boundClause(
  bound: Bound | null,
  tsExpr: string,
  idExpr: string,
): { sql: string; params: (string | number)[] } {
  if (bound === null) return { sql: "1 = 1", params: [] };
  if (bound.tie === "all") return { sql: `${tsExpr} <= ?`, params: [bound.ts] };
  if (bound.tie === "none") return { sql: `${tsExpr} < ?`, params: [bound.ts] };
  return {
    sql: `(${tsExpr} < ? or (${tsExpr} = ? and ${idExpr} < ?))`,
    params: [bound.ts, bound.ts, bound.id],
  };
}
