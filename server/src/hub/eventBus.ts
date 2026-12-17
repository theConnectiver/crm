// The per-user connection registry of the SSE channel (HUB-13). A frame is
// only ever handed to the connections of the user it is published for, so
// there is no code path that can reach another user's stream. The bus holds
// no event data: it forwards ready-made frames and forgets them.

/** One open stream: `send` writes a frame, `close` ends the connection. */
export type EventClient = { send(frame: string): void; close(): void };

export type EventBus = {
  /** Register a connection; returns its unregister. The oldest past the cap is closed. */
  add(userId: number, client: EventClient): () => void;
  /** Send a frame to every connection of this user, and to nobody else. */
  publish(userId: number, frame: string): void;
  /** Close every connection of this user. */
  closeUser(userId: number): void;
  /** Close every connection (server shutdown). */
  closeAll(): void;
  count(userId: number): number;
};

/** Connections one user may keep open (several tabs and devices). */
export const MAX_CONNECTIONS_PER_USER = 3;

export function createEventBus(
  maxPerUser: number = MAX_CONNECTIONS_PER_USER,
  log?: { warn: (msg: string) => void },
): EventBus {
  // A Set keeps insertion order: the first value is the oldest connection.
  const byUser = new Map<number, Set<EventClient>>();

  const remove = (userId: number, client: EventClient): void => {
    const set = byUser.get(userId);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) byUser.delete(userId);
  };

  return {
    add(userId, client) {
      const set = byUser.get(userId) ?? new Set<EventClient>();
      byUser.set(userId, set);
      set.add(client);
      while (set.size > maxPerUser) {
        const oldest = set.values().next().value as EventClient;
        set.delete(oldest);
        oldest.close();
      }
      return () => remove(userId, client);
    },
    publish(userId, frame) {
      for (const client of [...(byUser.get(userId) ?? [])]) {
        try {
          client.send(frame);
        } catch (err) {
          // A broken connection must not stop the others; its own close cleans up.
          log?.warn(
            `event-bus: send failed for user ${userId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    },
    closeUser(userId) {
      for (const client of [...(byUser.get(userId) ?? [])]) client.close();
    },
    closeAll() {
      for (const userId of [...byUser.keys()]) this.closeUser(userId);
    },
    count(userId) {
      return byUser.get(userId)?.size ?? 0;
    },
  };
}
