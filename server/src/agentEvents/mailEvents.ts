// AI-1: new mail as agent events. A subscriber of the shared mail feed (like
// the push and the SSE channel): the feed worker announces each batch it has
// just indexed, so this makes no JMAP call and keeps no cursor of its own. Only
// incoming mail (direction 'in') becomes an event; the backfill, which indexes
// old mail, never publishes to the subscribers. The event carries the headers
// the feed already holds (sender, subject), never a body.

import type { Db } from "../db/open.ts";
import type { FeedSubscribers } from "../mail/feed/feedSubscribers.ts";
import { mailScope } from "../mail/index/mailScope.ts";

/** Name of the subscriber in the feed's registry and in its log lines. */
export const AGENT_MAIL_SUBSCRIBER = "agent-events-mail";

export function subscribeAgentMailEvents(deps: {
  db: Db;
  subscribers: FeedSubscribers;
}): () => void {
  const scope = mailScope(deps.db);
  const insert = deps.db.prepare(
    "insert into agent_events (kind, user_id, data_json) values ('mail', ?, ?)",
  );
  return deps.subscribers.subscribe(AGENT_MAIL_SUBSCRIBER, (batch) => {
    for (const header of batch.headers ?? []) {
      // The feed header carries no direction: the index says received or sent.
      const message = scope.getMessage(batch.userId, header.emailId);
      if (!message || message.direction !== "in") continue;
      insert.run(
        batch.userId,
        JSON.stringify({
          emailId: header.emailId,
          subject: message.subject,
          from: header.fromAddress,
          receivedAt: message.receivedAt,
        }),
      );
    }
  });
}
