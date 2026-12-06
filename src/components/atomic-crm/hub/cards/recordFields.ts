import { useGetOne, type RaRecord } from "ra-core";

/** A string field of a timeline item, or null when it is not a string. */
export const asText = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

/** An id field (number or string) as a string, or null. */
export const asId = (value: unknown): string | null =>
  typeof value === "string" || typeof value === "number" ? String(value) : null;

/**
 * The live record behind a task or note card: it carries the current done
 * date / text after an edit, and `gone` is true once the record was deleted
 * (the thread cache is older than the delete), so the card disappears.
 * The data is the same shared resource the side panel lists.
 */
export const useLiveRecord = <T extends RaRecord>(
  resource: "tasks" | "contact_notes",
  id: string,
) => {
  const key = /^\d+$/.test(id) ? Number(id) : id;
  const { data, error } = useGetOne<T>(resource, { id: key }, { retry: false });
  const status = (error as { status?: number } | null)?.status;
  return { record: data, gone: status === 404 };
};
