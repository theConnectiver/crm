import { listEvents } from "../calendar/jmap.ts";
import { pushPollerAdmin } from "./poller.ts";
import type { CalendarReader } from "./triggers/types.ts";

const PAGE = 200;

/**
 * Reads one account's events through the push poller's administration client.
 * Lives in push/ so that client never leaves it.
 */
export function createCalendarReader(
  admin: typeof pushPollerAdmin = pushPollerAdmin,
): CalendarReader {
  return {
    async listEvents(accountId, window) {
      const client = admin();
      const all = [];
      for (let position = 0; ; position += PAGE) {
        const page = await listEvents(client, accountId, {
          ...window,
          position,
          limit: PAGE,
        });
        all.push(...page.events);
        if (page.events.length === 0 || position + PAGE >= page.total) break;
      }
      return all;
    },
  };
}
