import { lazy, type ComponentType } from "react";

import { clearChunkReloadFlag } from "./chunkReload";

type Loader<T extends ComponentType<any>> = () => Promise<{ default: T }>;

/**
 * `React.lazy` for a screen chunk. Chunks are fetched when their route opens
 * and never in a burst: the server rate-limits requests, and a burst of
 * preloads got answered 429, which failed the chunks of the screen in use.
 * A chunk that loads proves the deployed files match the page, so it clears
 * the reload-once flag (see chunkReload.ts).
 */
export function lazyScreen<T extends ComponentType<any>>(loader: Loader<T>) {
  return lazy(() =>
    loader().then((module) => {
      clearChunkReloadFlag();
      return module;
    }),
  );
}
