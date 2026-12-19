import { useStore } from "ra-core";
import { clampColumnWidth } from "./columnWidth";

/**
 * Widths in px chosen by the user for the columns of one list, kept in the
 * browser store under `storeKey`. A column without an entry has its automatic
 * width, which is also what a double click on its handle restores.
 */
export function useColumnWidths(
  storeKey: string,
): [
  Record<string, number>,
  (key: string, width: number) => void,
  (key: string) => void,
] {
  const [stored, setStored] = useStore<unknown>(storeKey, {});
  const raw =
    stored && typeof stored === "object"
      ? (stored as Record<string, unknown>)
      : {};
  const widths = Object.fromEntries(
    Object.entries(raw)
      .filter(
        (entry): entry is [string, number] =>
          typeof entry[1] === "number" && Number.isFinite(entry[1]),
      )
      .map(([key, width]) => [key, clampColumnWidth(width)]),
  );
  return [
    widths,
    (key, width) => setStored({ ...widths, [key]: clampColumnWidth(width) }),
    (key) => {
      const { [key]: _removed, ...rest } = widths;
      setStored(rest);
    },
  ];
}
