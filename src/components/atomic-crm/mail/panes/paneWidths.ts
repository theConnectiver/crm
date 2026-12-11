/** Widths, in px, of the two resizable mail panes (the reader takes the rest). */
export type PaneWidths = { folders: number; list: number };
export type PaneName = keyof PaneWidths;

export const DEFAULT_WIDTHS: PaneWidths = { folders: 216, list: 340 };
export const LIMITS: Record<PaneName, { min: number; max: number }> = {
  folders: { min: 180, max: 360 },
  list: { min: 300, max: 640 },
};
/** The reading pane never gets narrower than this. */
export const READER_MIN = 440;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Keeps both widths inside their limits and leaves the reader its minimum
 * width inside `total` px (the whole screen). The folder pane is served first.
 */
export function clampWidths(widths: PaneWidths, total?: number): PaneWidths {
  const folders = clamp(
    widths.folders,
    LIMITS.folders.min,
    total === undefined
      ? LIMITS.folders.max
      : Math.min(LIMITS.folders.max, total - LIMITS.list.min - READER_MIN),
  );
  const list = clamp(
    widths.list,
    LIMITS.list.min,
    total === undefined
      ? LIMITS.list.max
      : Math.min(LIMITS.list.max, total - folders - READER_MIN),
  );
  return { folders, list };
}

/** Width of the folder rail that replaces the folder pane when it is folded. */
export const RAIL_WIDTH = 56;

/**
 * Fits stored widths to the room the screen has right now. `total` is the
 * container width; when the folders are `folded` only the rail takes room, so
 * the list may grow into the freed space. The stored preference is untouched:
 * a wide screen gets its widths back once the window grows again.
 */
export function fitWidths(
  widths: PaneWidths,
  total: number | undefined,
  folded = false,
): PaneWidths {
  if (!folded || total === undefined) return clampWidths(widths, total);
  const own = clampWidths(widths);
  return {
    folders: own.folders,
    list: clamp(
      own.list,
      LIMITS.list.min,
      Math.min(LIMITS.list.max, total - RAIL_WIDTH - READER_MIN),
    ),
  };
}

export const storageKey = (userId: string | number | undefined) =>
  `crm.mail.paneWidths.${userId ?? "anonymous"}`;

export function readWidths(key: string): PaneWidths {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "");
    if (parsed && typeof parsed === "object") {
      const { folders, list } = parsed as Record<string, unknown>;
      if (Number.isFinite(folders) && Number.isFinite(list)) {
        return clampWidths({
          folders: folders as number,
          list: list as number,
        });
      }
    }
  } catch {
    // Missing or corrupt: the defaults apply.
  }
  return DEFAULT_WIDTHS;
}

export function saveWidths(key: string, widths: PaneWidths) {
  try {
    window.localStorage.setItem(key, JSON.stringify(widths));
  } catch {
    // Storage is a convenience: without it the panes simply reset on reload.
  }
}
