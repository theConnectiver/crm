import { useStore } from "ra-core";

export type Density = "comfortable" | "compact";

/** Row height classes: comfortable is the `--row-h` token, compact the dense 32 px of DESIGN.md. */
export const DENSITY_ROW_CLASS: Record<Density, string> = {
  comfortable: "h-(--row-h)",
  compact: "h-8",
};

/** Square target of the selection cell: it must not make a compact row taller than 32 px. */
export const DENSITY_CHECK_CLASS: Record<Density, string> = {
  comfortable: "size-11",
  compact: "size-8",
};

/** The row density of a table, kept in the browser store so a reload keeps it. */
export function useDensity(
  storeKey: string,
): [Density, (density: Density) => void] {
  const [stored, setStored] = useStore<Density>(
    `${storeKey}.density`,
    "comfortable",
  );
  return [stored === "compact" ? "compact" : "comfortable", setStored];
}
