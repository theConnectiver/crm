import { writeAudit } from "../audit.ts";
import { normalizeAddress } from "../contacts/addresses.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import { mailScope } from "../mail/index/mailScope.ts";
import { assertHeaderText, hasControl } from "../mail/submit/addresses.ts";
import { requireIdentity } from "../mail/submit/identities.ts";
import {
  prefixedSubject,
  type AttachmentRef,
} from "../mail/submit/original.ts";
import {
  sendMessage,
  type ComposeInput,
  type ComposeLimits,
  type SendLog,
} from "../mail/submit/send.ts";
import { createRateLimiter } from "../security/rate-limit.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";

// Send from the contact hub (HUB-8). The recipient is always one of the
// contact's own addresses, never a free one; the sender is an identity of the
// caller's mailbox; the threading headers come from the last exchanged message.

export const SEND_PER_MINUTE = 20;
export const SEND_PER_HOUR = 200;
const KEY_TTL_MS = 10 * 60_000;
const MAX_KEYS = 1000;
/** How many of the newest indexed messages with the contact a reply may target. */
const RECENT_WINDOW = 200;

/** Too many sends: the route turns it into a 429 with `Retry-After`. */
export class SendRateLimited extends HttpError {
  retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super(429, "Too many messages sent. Try again later.");
    this.name = "SendRateLimited";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export type HubSendBody = {
  identityId: string;
  addressId: string;
  html: string;
  /** The subject as the user edited it; absent means "Re:" of the last message. */
  subject?: string | undefined;
  /** Blobs uploaded to the caller's own mailbox (`POST .../blobs`). */
  attachments?: AttachmentRef[] | undefined;
  /** The caller's own draft this message replaces; it is destroyed after the send. */
  draftId?: string | undefined;
  replyToEmailId?: string | undefined;
  idempotencyKey: string;
};

export type HubSendInput = {
  admin: StalwartAdminClient;
  /** Stalwart account id of the caller (the Actor's subject). */
  accountId: string;
  user: { id: number; email: string };
  /** Audit actor name (`session:<email>`). */
  auditActor: string | null;
  contactId: number;
  body: HubSendBody;
  log: SendLog;
};

export type HubSendAck = { emailId: string; replayed: boolean };

type Remembered = {
  fingerprint: string;
  expiresAt: number;
  emailId: Promise<string>;
};

/** Drop the control characters of an indexed subject so it is safe as a header. */
export const headerSafe = (text: string): string =>
  [...text]
    .map((c) => (hasControl(c) ? " " : c))
    .join("")
    .trim();

export function createHubSender(opts: {
  db: Db;
  limits: ComposeLimits;
  now: () => number;
}) {
  const { db, limits, now } = opts;
  const scope = mailScope(db);
  const perMinute = createRateLimiter({
    max: SEND_PER_MINUTE,
    windowMs: 60_000,
    now,
  });
  const perHour = createRateLimiter({
    max: SEND_PER_HOUR,
    windowMs: 3_600_000,
    now,
  });
  const seen = new Map<string, Remembered>();

  const remember = (key: string, entry: Remembered): void => {
    const t = now();
    for (const [k, v] of seen) if (v.expiresAt <= t) seen.delete(k);
    while (seen.size >= MAX_KEYS)
      seen.delete(seen.keys().next().value as string);
    seen.set(key, entry);
  };

  /** A step after the message left: its failure is logged (class only), never raised. */
  const afterSend = (log: SendLog, step: string, run: () => void): void => {
    try {
      run();
    } catch (error) {
      log.error(
        { step, kind: error instanceof Error ? error.name : "unknown" },
        "post-send step failed; the message was sent",
      );
    }
  };

  async function deliver(
    input: HubSendInput,
    address: string,
    addresses: string[],
  ): Promise<string> {
    const { admin, accountId, user, contactId, body, log } = input;
    // A foreign or unknown identity is a 403 before anything is read or sent.
    const identity = await requireIdentity(admin, accountId, body.identityId);

    const recent = scope.timelineByAddresses(
      user.id,
      addresses,
      null,
      RECENT_WINDOW,
    );
    const explicit = body.replyToEmailId !== undefined;
    const target = explicit
      ? recent.find((m) => m.emailId === body.replyToEmailId)
      : recent[0];
    if (explicit && !target) throw new HttpError(404, "Not found.");

    const baseSubject = target ? headerSafe(target.subject) : "";
    const attachments = body.attachments ?? [];
    const compose = (
      replyTo: string | undefined,
      subject: string,
    ): ComposeInput => ({
      identityId: identity.id,
      to: [{ email: address }],
      cc: [],
      bcc: [],
      subject,
      html: body.html,
      attachments,
      draftId: body.draftId,
      reply: replyTo ? { emailId: replyTo, mode: "reply" as const } : undefined,
    });
    const oneRecipient = { ...limits, maxRecipients: 1 };

    // An edited subject wins; otherwise it is "Re:" of the last message.
    const typedSubject =
      body.subject === undefined ? null : body.subject.trim();
    let sentSubject =
      typedSubject ??
      (baseSubject === "" ? "" : prefixedSubject(baseSubject, "reply"));
    let sent;
    try {
      sent = await sendMessage(
        admin,
        accountId,
        compose(target?.emailId, sentSubject),
        oneRecipient,
        log,
      );
    } catch (error) {
      // The implicit "last message" is gone from the mailbox (index drift):
      // nothing was sent yet, so send it unthreaded. An explicit one stays a 404.
      if (
        explicit ||
        !target ||
        !(error instanceof HttpError) ||
        error.statusCode !== 404
      ) {
        throw error;
      }
      sentSubject = typedSubject ?? "";
      sent = await sendMessage(
        admin,
        accountId,
        compose(undefined, sentSubject),
        oneRecipient,
        log,
      );
    }

    afterSend(log, "indexOut", () =>
      scope.upsertMessages(user.id, [
        {
          emailId: sent.id,
          threadId: null,
          receivedAt: now(),
          direction: "out",
          mailboxRole: "sent",
          subject: sentSubject,
          hasAttachment: attachments.length > 0,
          senderVerified: null,
          parties: [
            { role: "from", address: normalizeAddress(identity.email) },
            { role: "to", address },
          ],
        },
      ]),
    );
    afterSend(log, "audit", () =>
      writeAudit(db, {
        actor: input.auditActor,
        action: "create",
        entity: "hub_message",
        recordId: contactId,
        // No body, no subject: identifiers only.
        after: {
          identityId: identity.id,
          address,
          emailId: sent.id,
          replyToEmailId: target?.emailId ?? null,
        },
      }),
    );
    return sent.id;
  }

  return async function send(input: HubSendInput): Promise<HubSendAck> {
    const { user, contactId, body } = input;
    assertHeaderText(body.addressId, "The address");
    if (body.subject !== undefined)
      assertHeaderText(body.subject, "The subject");
    if (body.html.trim() === "")
      throw new HttpError(400, "The message is empty.");
    if (!db.prepare("select 1 from contact_refs where id = ?").get(contactId)) {
      throw new HttpError(404, "Not found.");
    }
    const addresses = (
      db
        .prepare(
          "select address_norm from contact_addresses where contact_id = ?",
        )
        .all(contactId) as { address_norm: string }[]
    ).map((r) => r.address_norm);
    const address = normalizeAddress(body.addressId);
    if (address === "" || !addresses.includes(address)) {
      throw new HttpError(
        400,
        "The address is not one of this contact's addresses.",
      );
    }

    const key = `${user.id}:${contactId}:${body.idempotencyKey}`;
    const fingerprint = JSON.stringify([
      body.identityId,
      address,
      body.replyToEmailId ?? null,
      body.html,
      body.subject?.trim() ?? null,
      (body.attachments ?? []).map((a) => a.blobId),
    ]);
    const prior = seen.get(key);
    if (prior && prior.expiresAt > now()) {
      if (prior.fingerprint !== fingerprint) {
        throw new HttpError(
          409,
          "This idempotency key was already used for another message.",
        );
      }
      return { emailId: await prior.emailId, replayed: true };
    }

    const minute = perMinute.hit(String(user.id));
    const hour = perHour.hit(String(user.id));
    if (!minute.allowed || !hour.allowed) {
      throw new SendRateLimited(
        Math.max(
          minute.allowed ? 0 : minute.retryAfterSeconds,
          hour.allowed ? 0 : hour.retryAfterSeconds,
        ),
      );
    }

    const run = deliver(input, address, addresses);
    remember(key, { fingerprint, expiresAt: now() + KEY_TTL_MS, emailId: run });
    try {
      return { emailId: await run, replayed: false };
    } catch (error) {
      seen.delete(key);
      throw error;
    }
  };
}

export type HubSender = ReturnType<typeof createHubSender>;
