// The registry of the mail feed's consumers (HUB-3, D-H4). Each consumer
// (push, invitations, appointment detection, the SSE channel) registers one
// function; the worker calls them after the index upsert. The batch carries
// the ids and, in memory only, the few headers a consumer cannot get from the
// index (HUB-10). They are never logged or stored, and no body ever travels
// through this registry.

/** Headers of one indexed message, for in-process consumers (HUB-10). */
export type FeedHeader = {
  emailId: string;
  /** First From entry: display name (may be empty) and address as sent. */
  fromName: string;
  fromAddress: string;
  /** Trimmed subject, not clipped. */
  subject: string;
  /** The message has the `$seen` keyword. */
  seen: boolean;
  /** The message is in the Inbox mailbox. */
  inInbox: boolean;
};

export type FeedBatch = {
  userId: number;
  emailIds: string[];
  /** One entry per id of `emailIds`, same order. */
  headers?: FeedHeader[];
};
export type FeedSubscriber = (batch: FeedBatch) => void | Promise<void>;

export type FeedSubscribers = {
  /** Register a consumer under a name used in logs; returns its unsubscribe. */
  subscribe(name: string, subscriber: FeedSubscriber): () => void;
  /** Call every consumer in turn. Never rejects: a failing consumer is logged. */
  publish(
    batch: FeedBatch,
    log?: { warn: (msg: string) => void },
  ): Promise<void>;
  readonly size: number;
};

export function createFeedSubscribers(): FeedSubscribers {
  const entries = new Map<symbol, { name: string; fn: FeedSubscriber }>();
  return {
    subscribe(name, fn) {
      const key = Symbol(name);
      entries.set(key, { name, fn });
      return () => {
        entries.delete(key);
      };
    },
    async publish(batch, log) {
      if (batch.emailIds.length === 0) return;
      for (const { name, fn } of [...entries.values()]) {
        try {
          await fn({
            userId: batch.userId,
            emailIds: [...batch.emailIds],
            headers: (batch.headers ?? []).map((h) => ({ ...h })),
          });
        } catch (error) {
          const kind = error instanceof Error ? error.name : "Error";
          log?.warn(`feed: subscriber ${name} failed (${kind})`);
        }
      }
    },
    get size() {
      return entries.size;
    },
  };
}
