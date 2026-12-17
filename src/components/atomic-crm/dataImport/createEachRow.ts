import { ImportDateError } from "./parseDate";
import type { ImportRowError, ReportImportError } from "./types";

/**
 * Creates one record per row and reports how many actually landed.
 *
 * `Promise.all` would reject on the first row the database refuses while the
 * other creates have already fired, so `usePapaParse` counted a whole batch as
 * failed even though most of its records existed — users then fixed the file
 * and re-imported, duplicating everything that had gone through. Settling every
 * create instead keeps the report in line with what was written.
 */
export const createEachRow = async (
  creates: Promise<unknown>[],
  report?: ReportImportError,
): Promise<number> => {
  const results = await Promise.allSettled(creates);
  let rejectedCount = 0;
  results.forEach((result, index) => {
    if (result.status !== "rejected") return;
    rejectedCount += 1;
    console.error("Failed to import a row", result.reason);
    report?.(toRowError(index + 1, result.reason));
  });
  return results.length - rejectedCount;
};

const toRowError = (row: number, reason: unknown): ImportRowError =>
  reason instanceof ImportDateError
    ? { row, column: reason.column, value: reason.value, code: reason.code }
    : {
        row,
        code: "rejected",
        message: reason instanceof Error ? reason.message : String(reason),
      };
