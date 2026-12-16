// A deploy replaces the hashed chunk files, so a page that still holds the old
// references fails to fetch a screen. One automatic reload picks up the new
// HTML; the flag keeps a second failure from looping. The flag is cleared as
// soon as a screen chunk loads, so a later deploy can self-heal again.
const CHUNK_RELOAD_KEY = "chunk-reload";

const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading (CSS )?chunk [\w-]+ failed/i;

export const isChunkLoadError = (error: unknown): boolean =>
  error instanceof Error &&
  (error.name === "ChunkLoadError" || CHUNK_ERROR.test(error.message));

const reloadPage = () => window.location.reload();

// Private mode or blocked storage can make sessionStorage throw: treat the
// flag as unset rather than crash the error handler itself.
const readFlag = (): boolean => {
  try {
    return Boolean(sessionStorage.getItem(CHUNK_RELOAD_KEY));
  } catch {
    return false;
  }
};

/** Reloads the page once per failure streak; false when it already did. */
export const reloadOnceForChunkError = (reload = reloadPage): boolean => {
  if (readFlag()) return false;
  try {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, "1");
  } catch {
    // Without storage we cannot guard against a loop: do not reload at all.
    return false;
  }
  reload();
  return true;
};

export const clearChunkReloadFlag = (): void => {
  try {
    sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
};

/** Manual retry after the automatic attempt failed: start a fresh streak. */
export const forceReload = (): void => {
  clearChunkReloadFlag();
  reloadPage();
};
