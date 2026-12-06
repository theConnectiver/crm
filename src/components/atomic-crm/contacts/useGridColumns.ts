import { useStore } from "ra-core";
import {
  DEFAULT_GRID_COLUMNS,
  GRID_COLUMNS,
  GRID_COLUMNS_STORE_KEY,
  GRID_WIDTHS_STORE_KEY,
  clampWidth,
  sanitizeColumns,
  sanitizeWidths,
  type ContactGridColumn,
  type ContactGridColumnKey,
} from "./contactGrid";

/** The chosen columns, in order. The choice is kept in the browser store, so a reload keeps it. */
export function useGridColumnKeys(): [
  ContactGridColumnKey[],
  (keys: ContactGridColumnKey[]) => void,
] {
  const [stored, setStored] = useStore<unknown>(
    GRID_COLUMNS_STORE_KEY,
    DEFAULT_GRID_COLUMNS,
  );
  return [sanitizeColumns(stored), (keys) => setStored(sanitizeColumns(keys))];
}

export function useGridColumns(): ContactGridColumn[] {
  const [keys] = useGridColumnKeys();
  return keys.flatMap((key) => GRID_COLUMNS.filter((c) => c.key === key));
}

/** The width in px of every column, and the setter of one. Kept in the browser store like the columns. */
export function useGridWidths(): [
  Record<ContactGridColumnKey, number>,
  (key: ContactGridColumnKey, width: number) => void,
] {
  const [stored, setStored] = useStore<unknown>(GRID_WIDTHS_STORE_KEY, {});
  const raw =
    stored && typeof stored === "object"
      ? (stored as Record<string, unknown>)
      : {};
  return [
    sanitizeWidths(stored),
    (key, width) => setStored({ ...raw, [key]: clampWidth(width) }),
  ];
}
