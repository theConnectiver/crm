// A deploy replaces the hashed chunk files, so a page that still holds the old
// references fails to fetch a screen. One automatic reload picks up the new
// HTML. The key holds the time of the last automatic reload: a second one is
// refused while it is inside the guard window. Successful chunk loads do not
// touch the key, so a nested chunk that fails persistently cannot loop the page
// through reload, load, fail, reload.
const CHUNK_RELOAD_KEY = "chunk-reload";

/** Minimum delay between two automatic reloads. */
export const CHUNK_RELOAD_GUARD_MS = 10_000;

const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading (CSS )?chunk [\w-]+ failed/i;

export const isChunkLoadError = (error: unknown): boolean =>
  error instanceof Error &&
  (error.name === "ChunkLoadError" || CHUNK_ERROR.test(error.message));

const reloadPage = () => window.location.reload();

// Private mode or blocked storage can make sessionStorage throw: treat the
// timestamp as unset rather than crash the error handler itself.
const readLastReload = (): number | null => {
  try {
    const raw = sessionStorage.getItem(CHUNK_RELOAD_KEY);
    if (raw === null) return null;
    const at = Number(raw);
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
};

// Kept in memory too: a storage clear must not reopen the guard within the same
// page life. sessionStorage is what carries the timestamp across the reload.
let lastReloadInPage: number | null = null;

const writeLastReload = (at: number): boolean => {
  lastReloadInPage = at;
  try {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(at));
    return true;
  } catch {
    return false;
  }
};

/**
 * Reloads the page for a chunk error, unless an automatic reload happened less
 * than CHUNK_RELOAD_GUARD_MS ago. False when it refused to reload. The clock is
 * injectable for tests.
 */
export const reloadOnceForChunkError = (
  reload = reloadPage,
  now: () => number = Date.now,
): boolean => {
  const current = now();
  const stored = readLastReload();
  const candidates = [stored, lastReloadInPage].filter(
    (at): at is number => at !== null,
  );
  const last = candidates.length ? Math.max(...candidates) : null;
  if (last !== null && current - last < CHUNK_RELOAD_GUARD_MS) return false;
  // Without storage the timestamp cannot survive the reload: do not reload.
  if (!writeLastReload(current)) return false;
  reload();
  return true;
};

/** Test helper: forgets the in-page timestamp so each test starts clean. */
export const resetReloadGuardForTests = (): void => {
  lastReloadInPage = null;
};

/** Manual retry after the automatic attempt failed: the person asked for it. */
export const forceReload = (): void => {
  lastReloadInPage = null;
  try {
    sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
  reloadPage();
};
