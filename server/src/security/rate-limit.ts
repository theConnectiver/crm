const MAX_KEYS = 50_000;

export type RateLimiter = ReturnType<typeof createRateLimiter>;

/** Fixed-window counter per key, in memory. One process, so no shared store. */
export function createRateLimiter(opts: {
  max: number;
  windowMs: number;
  now: () => number;
}) {
  const { max, windowMs, now } = opts;
  const buckets = new Map<string, { count: number; resetAt: number }>();

  function sweep(t: number) {
    if (buckets.size < MAX_KEYS) return;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= t) buckets.delete(key);
    }
    // Still full of live keys: drop the oldest rather than grow.
    while (buckets.size >= MAX_KEYS) {
      buckets.delete(buckets.keys().next().value as string);
    }
  }

  return {
    /** Count one event for `key`. `allowed` turns false once past `max` in the window. */
    hit(key: string): { allowed: boolean; retryAfterSeconds: number } {
      const t = now();
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= t) {
        sweep(t);
        bucket = { count: 0, resetAt: t + windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      return {
        allowed: bucket.count <= max,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - t) / 1000)),
      };
    },

    /** Give back one counted event (a reservation that turned out not to be a failure). */
    release(key: string): void {
      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now()) return;
      bucket.count -= 1;
      if (bucket.count <= 0) buckets.delete(key);
    },

    /** Forget `key`'s count. */
    reset(key: string): void {
      buckets.delete(key);
    },

    /** True once `key` has used up its budget, without counting anything. */
    blocked(key: string): { retryAfterSeconds: number } | undefined {
      const t = now();
      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= t || bucket.count < max)
        return undefined;
      return {
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - t) / 1000)),
      };
    },
  };
}
