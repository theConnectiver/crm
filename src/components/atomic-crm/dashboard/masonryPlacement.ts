export type MasonryItem = { id: string; span: number; height: number };
export type Placement = {
  column: number;
  span: number;
  top: number;
  /** Natural height plus the stretch that closes the holes under the card. */
  height: number;
};

type Result = {
  placements: Map<string, Placement>;
  height: number;
  /** Area (in px of column height) that no card could be stretched over. */
  holes: number;
  stretched: number;
};

/** Places the cards in order, card `i` at column `starts[i]`. */
const simulate = (
  items: MasonryItem[],
  starts: number[],
  columns: number,
  gap: number,
): Result => {
  const bottoms: number[] = Array(columns).fill(0);
  const last: (Placement | undefined)[] = Array(columns).fill(undefined);
  const placements = new Map<string, Placement>();
  let holes = 0;
  let stretched = 0;

  // Lowers the end of a column to `to` by growing the card that ends it (and
  // so every column that card covers); a wide card with another card under
  // part of it cannot grow, and the gap stays a hole.
  const stretch = (column: number, to: number) => {
    const missing = to - bottoms[column];
    if (missing <= 0) return;
    const card = last[column];
    const free =
      card &&
      Array.from({ length: card.span }, (_, k) => card.column + k).every(
        (c) => last[c] === card,
      );
    if (!card || !free) {
      holes += missing;
      return;
    }
    card.height += missing;
    stretched += missing * card.span;
    for (let c = card.column; c < card.column + card.span; c++) {
      bottoms[c] += missing;
    }
  };

  items.forEach((item, index) => {
    const span = Math.max(1, Math.min(item.span, columns));
    const column = starts[index];
    const top = Math.max(...bottoms.slice(column, column + span));
    for (let c = column; c < column + span; c++) stretch(c, top);
    const placement = { column, span, top, height: item.height };
    placements.set(item.id, placement);
    for (let c = column; c < column + span; c++) {
      bottoms[c] = top + item.height + gap;
      last[c] = placement;
    }
  });
  const end = Math.max(...bottoms);
  for (let c = 0; c < columns; c++) stretch(c, end);
  return { placements, height: Math.max(0, end - gap), holes, stretched };
};

const SEARCH_LIMIT = 8;

/**
 * Places cards in order so that no hole is left. Every start column of every
 * card is tried (a start page has a handful of widgets); the arrangement with
 * the fewest holes wins, then the lowest page, then the least stretching. Where
 * a column ends above the others, the card that ends it is stretched, so the
 * columns end on one line. More cards than SEARCH_LIMIT fall back to placing each
 * at the lowest column window.
 */
export const placeMasonry = (
  items: MasonryItem[],
  columns: number,
  gap: number,
): { placements: Map<string, Placement>; height: number } => {
  const spans = items.map((item) => Math.max(1, Math.min(item.span, columns)));
  let best: Result | undefined;
  const consider = (starts: number[]) => {
    const result = simulate(items, starts, columns, gap);
    if (
      !best ||
      result.holes < best.holes ||
      (result.holes === best.holes &&
        (result.height < best.height ||
          (result.height === best.height && result.stretched < best.stretched)))
    ) {
      best = result;
    }
  };

  if (items.length <= SEARCH_LIMIT) {
    const starts: number[] = [];
    const walk = (index: number) => {
      if (index === items.length) return consider(starts);
      for (let c = 0; c + spans[index] <= columns; c++) {
        starts[index] = c;
        walk(index + 1);
      }
    };
    walk(0);
  } else {
    // Greedy: each card at the window whose lowest point is the highest.
    const starts: number[] = [];
    const bottoms: number[] = Array(columns).fill(0);
    items.forEach((item, index) => {
      let pick = 0;
      let top = Infinity;
      for (let c = 0; c + spans[index] <= columns; c++) {
        const reach = Math.max(...bottoms.slice(c, c + spans[index]));
        if (reach < top) {
          top = reach;
          pick = c;
        }
      }
      starts[index] = pick;
      for (let c = pick; c < pick + spans[index]; c++) {
        bottoms[c] = top + item.height + gap;
      }
    });
    consider(starts);
  }
  const { placements, height } = best ?? {
    placements: new Map<string, Placement>(),
    height: 0,
  };
  return { placements, height };
};
