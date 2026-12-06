// One job at a time per user between the backfill and the reconcile (HUB-3c).
// In process only: the server is a single process (SQLite WAL).

export type UserLock = {
  /** Runs `fn` unless the user is busy; resolves undefined when it was busy. */
  tryRun<T>(userId: number, fn: () => Promise<T>): Promise<T | undefined>;
};

export function createUserLock(): UserLock {
  const busy = new Set<number>();
  return {
    async tryRun(userId, fn) {
      if (busy.has(userId)) return undefined;
      busy.add(userId);
      try {
        return await fn();
      } finally {
        busy.delete(userId);
      }
    },
  };
}
