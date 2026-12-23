// The nesting limit of a received HTML body. Both parsers of the renderer (the
// style sheet pass and the sanitizer) count with it, on the tags they really
// see, so no difference in how they read a document can get around it.

/**
 * Open elements allowed at once. A parser costs time proportional to this depth
 * per tag, so an unbounded one is quadratic. Real newsletters stay well under
 * 200.
 */
export const MAX_HTML_DEPTH = 500;

export class HtmlTooDeepError extends Error {
  constructor() {
    super(`HTML nested deeper than ${MAX_HTML_DEPTH} elements`);
    this.name = "HtmlTooDeepError";
  }
}

/** One counter per parse: `open` throws `HtmlTooDeepError` past the limit. */
export function createDepthGuard(): { open(): void; close(): void } {
  let depth = 0;
  return {
    open() {
      depth += 1;
      if (depth > MAX_HTML_DEPTH) throw new HtmlTooDeepError();
    },
    close() {
      depth -= 1;
    },
  };
}
