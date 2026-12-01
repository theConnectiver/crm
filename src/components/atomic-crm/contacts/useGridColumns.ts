import { useStore } from "ra-core";
import {
  DEFAULT_GRID_COLUMNS,
  GRID_COLUMNS,
  GRID_COLUMNS_STORE_KEY,
  sanitizeColumns,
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
