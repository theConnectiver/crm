// What the SSE channel says (HUB-13, D-H4). One event type, ids only: the
// payload has no subject, no address and no message count. A client that gets
// it refetches through the normal routes, which apply the caller's own scope.

import type { Db } from "../db/open.ts";
import type { FeedSubscribers } from "../mail/feed/feedSubscribers.ts";
import { mailScope } from "../mail/index/mailScope.ts";
import type { EventBus } from "./eventBus.ts";

/** Above this many contacts the event names none and says `unknown`: refetch everything. */
export const MAX_CONTACT_IDS = 50;

export type MailChanged = {
  type: "mail.changed";
  /** Contacts whose conversation changed, ascending. */
  contactIds: number[];
  /** Some counterpart address belongs to no contact (or too many contacts changed). */
  unknown: boolean;
};

/**
 * The event for a batch of newly indexed messages of one user, or null when
 * the messages have no counterpart. `userId` is the feed's user, never input.
 */
export function mailChangedFor(
  db: Db,
  userId: number,
  emailIds: string[],
): MailChanged | null {
  const addresses = mailScope(db).counterpartAddresses(userId, emailIds);
  if (addresses.length === 0) return null;
  const rows = db
    .prepare(
      `select distinct address_norm, contact_id from contact_addresses
        where address_norm in (select value from json_each(?))`,
    )
    .all(JSON.stringify(addresses)) as {
    address_norm: string;
    contact_id: number;
  }[];
  const held = new Set(rows.map((r) => r.address_norm));
  const contactIds = [...new Set(rows.map((r) => r.contact_id))].sort(
    (a, b) => a - b,
  );
  const unknown = addresses.some((a) => !held.has(a));
  if (contactIds.length > MAX_CONTACT_IDS) {
    return { type: "mail.changed", contactIds: [], unknown: true };
  }
  return { type: "mail.changed", contactIds, unknown };
}

/** The SSE text frame of an event. */
export const formatFrame = (event: MailChanged): string =>
  `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

/** Register the channel on the feed: each indexed batch becomes one frame for its user. */
export function subscribeMailEvents(
  subscribers: FeedSubscribers,
  db: Db,
  bus: EventBus,
): () => void {
  return subscribers.subscribe("sse", ({ userId, emailIds }) => {
    if (bus.count(userId) === 0) return;
    const event = mailChangedFor(db, userId, emailIds);
    if (event) bus.publish(userId, formatFrame(event));
  });
}
