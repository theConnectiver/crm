export const MIN_COLUMN_WIDTH = 96;
export const MAX_COLUMN_WIDTH = 640;

export const clampColumnWidth = (width: number): number =>
  Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)));
