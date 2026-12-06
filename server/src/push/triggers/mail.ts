// Mail push (PUSH-4, PRD 14; moved onto the shared mail feed by HUB-10): a push
// when new mail reaches a user's inbox. The feed worker (mail/feed) already
// reads each active user's mailbox once per tick, so this is a subscriber: it
// makes no JMAP call and keeps no cursor (the feed worker owns the cursor, and
// calls subscribers after saving it, so a restart never repeats a push).
//
// Content is unchanged from the polling trigger: one new message gives its
// sender and subject with a deep link, several give a count. Mail already
// seen, mail from the user's own address and mail outside the Inbox are not
// announced. Only users with the mail switch on, an enabled account and a push
// subscription are notified.

import type { Db } from "../../db/open.ts";
import type {
  FeedHeader,
  FeedSubscriber,
} from "../../mail/feed/feedSubscribers.ts";
import type { PushPayload, PushSender } from "../sender.ts";

/** Name of the subscriber in the feed's registry and in its log lines. */
export const MAIL_PUSH_SUBSCRIBER = "push-mail";
const MAX_TITLE = 60;
const MAX_BODY = 140;
const NO_SUBJECT = "(sans objet)";

export type MailPushDeps = {
  db: Db;
  sender: Pick<PushSender, "sendToUser">;
};

// The whole JSON payload must stay under 1024 bytes. A JSON-escaped character
// takes up to 6 bytes (control characters), so the title and body are clipped
// by the bytes of their JSON-escaped form, not by characters.
const MAX_TITLE_BYTES = 200;
const MAX_BODY_BYTES = 500;
const MAX_URL_LENGTH = 200;
const jsonBytes = (text: string) => Buffer.byteLength(JSON.stringify(text)) - 2;

const clip = (text: string, maxChars: number, maxBytes: number) => {
  const chars = Array.from(text);
  const fits = (s: string) => jsonBytes(s) <= maxBytes;
  if (chars.length <= maxChars && fits(text)) return text;
  let out = chars.slice(0, maxChars - 1).join("");
  while (out !== "" && !fits(`${out}…`))
    out = Array.from(out).slice(0, -1).join("");
  return `${out}…`;
};

function payloadFor(messages: FeedHeader[]): PushPayload {
  const [first] = messages;
  if (messages.length === 1 && first) {
    const url = `/mail?message=${encodeURIComponent(first.emailId)}`;
    return {
      title: clip(
        first.fromName || first.fromAddress,
        MAX_TITLE,
        MAX_TITLE_BYTES,
      ),
      body: clip(first.subject || NO_SUBJECT, MAX_BODY, MAX_BODY_BYTES),
      url: url.length > MAX_URL_LENGTH ? "/mail" : url,
      tag: "mail",
    };
  }
  return {
    title: "COSMO CRM",
    body: `${messages.length} nouveaux messages`,
    url: "/mail",
    tag: "mail",
  };
}

/** The feed subscriber: one push per batch of new, unseen inbox mail. */
export function createMailPushSubscriber(deps: MailPushDeps): FeedSubscriber {
  const { db, sender } = deps;
  const eligible = db.prepare(
    `select u.email
     from users u
     left join push_prefs p on p.user_id = u.id
     where u.id = ?
       and u.disabled_at is null
       and coalesce(p.mail, 1) = 1
       and exists (select 1 from push_subscriptions s where s.user_id = u.id)`,
  );
  return async (batch) => {
    const headers = batch.headers ?? [];
    if (headers.length === 0) return;
    const user = eligible.get(batch.userId) as { email: string } | undefined;
    if (!user) return;
    const own = user.email.trim().toLowerCase();
    const toNotify = headers.filter(
      (h) => h.inInbox && !h.seen && h.fromAddress.trim().toLowerCase() !== own,
    );
    if (toNotify.length === 0) return;
    await sender.sendToUser(batch.userId, payloadFor(toNotify), {
      topic: "mail",
      urgency: "normal",
    });
  };
}
