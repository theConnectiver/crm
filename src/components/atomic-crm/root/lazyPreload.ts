import { lazy, type ComponentType } from "react";

type Loader<T extends ComponentType<any>> = () => Promise<{ default: T }>;

const loaders: Array<() => Promise<unknown>> = [];

/** `React.lazy` that also records its loader so the chunk can be preloaded. */
export function lazyScreen<T extends ComponentType<any>>(loader: Loader<T>) {
  loaders.push(loader);
  return lazy(loader);
}

/**
 * Fetch every screen chunk once the shell is idle, so opening a screen, or a
 * dialog inside it, never waits on the network the way the eager build did.
 */
export function preloadScreens(): void {
  for (const load of loaders) load().catch(() => undefined);
}
