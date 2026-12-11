import { useCallback, useState } from "react";

import {
  clamp,
  clearStoredSize,
  readStoredSize,
  writeStoredSize,
} from "./splitStorage";

export type SizeBounds = { min: number; max: number; initial: number };

/**
 * A pane size kept in localStorage under `storageKey`. A corrupt or
 * out-of-range stored value falls back to `initial`; `reset` restores it and
 * forgets the stored one; `commit` stores the size once a drag ends.
 */
export const useResizableSize = (
  storageKey: string,
  { min, max, initial }: SizeBounds,
) => {
  const [size, setSize] = useState(() =>
    readStoredSize(storageKey, min, max, initial),
  );
  const preview = useCallback(
    (next: number) => setSize(clamp(next, min, max)),
    [min, max],
  );
  const commit = useCallback(
    (next: number) => {
      const value = clamp(next, min, max);
      setSize(value);
      writeStoredSize(storageKey, value);
    },
    [storageKey, min, max],
  );
  const reset = useCallback(() => {
    clearStoredSize(storageKey);
    setSize(initial);
  }, [storageKey, initial]);
  return { size, preview, commit, reset };
};
