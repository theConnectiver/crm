/** Persisted pane sizes: a number in localStorage, checked on every read. */

export const readStoredSize = (
  key: string,
  min: number,
  max: number,
  fallback: number,
): number => {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value) || raw.trim() === "") return fallback;
    if (value < min || value > max) return fallback;
    return Math.round(value);
  } catch {
    return fallback;
  }
};

export const writeStoredSize = (key: string, value: number): void => {
  try {
    window.localStorage.setItem(key, String(Math.round(value)));
  } catch {
    // Storage is blocked or full: the size just does not persist.
  }
};

export const clearStoredSize = (key: string): void => {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
};

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

export const storedFlag = (key: string, fallback: boolean): boolean => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === "1" ? true : raw === "0" ? false : fallback;
  } catch {
    return fallback;
  }
};

export const writeStoredFlag = (key: string, value: boolean): void => {
  try {
    window.localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // Not persisted.
  }
};
