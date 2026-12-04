// Automatic handling of one invitation mail (INT-3, PRD 15 I2, decision D-I2).
//
// Only a VERIFIED invitation (INT-1: the organizer is the sender and our own
// server reported DMARC or aligned DKIM as passed) acts on the calendar:
//   REQUEST, no local copy   -> a tentative event is created;
//   REQUEST, higher SEQUENCE -> the local copy is updated;
//   CANCEL                   -> the local copy is marked cancelled.
// Everything else changes nothing. The write goes through JMAP
// `CalendarEvent/set` without `sendSchedulingMessages`, and the scan opens no
// connection other than to the internal Stalwart, so the organizer is never
// told. A stored event is only touched when its organizer is the one the mail
// names: a verified stranger cannot overwrite an event by guessing its uid.
//
// A message is handled once (`intake_log` is unique per user and message); the
// uid lookup in the user's own calendar keeps a re-run from duplicating an event.

import { writeAudit } from "../audit.ts";
import {
  createEvent,
  getEvent,
  listCalendars,
  updateEvent,
} from "../calendar/jmap.ts";
import type { Db } from "../db/open.ts";
import { readInvitation } from "../mail/render/invitationRoute.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import {
  invitationToEvent,
  invitationToPatch,
  organizerOf,
} from "./invitationEvent.ts";

export type IntakeUser = { id: number; accountId: string; email: string };

export type ScanDeps = {
  db: Db;
  /** The administration client, read per scan so a reconfigured one is used. */
  admin: () => StalwartAdminClient;
  /** Our server's authserv-id, the one a trustworthy Authentication-Results names. */
  authservId: string | null;
};

type Action = "inserted" | "updated" | "cancelled" | "skipped" | "failed";
export type Outcome = { action: Action; reason?: string };

type Handled = {
  action: Action;
  reason?: string;
  uid: string;
  sequence: number;
  eventId?: string;
};

export function alreadyHandled(
  db: Db,
  userId: number,
  messageId: string,
): boolean {
  return (
    db
      .prepare(
        "select 1 from intake_log where user_id = ? and kind = 'invitation' and message_id = ?",
      )
      .get(userId, messageId) !== undefined
  );
}

/** One row in `intake_log`, plus its audit row when the calendar was written. */
export function record(
  db: Db,
  user: IntakeUser,
  messageId: string,
  handled: Pick<Handled, "action" | "reason"> &
    Partial<Pick<Handled, "uid" | "sequence" | "eventId">>,
): void {
  db.transaction(() => {
    const row = db
      .prepare(
        `insert or ignore into intake_log
           (user_id, kind, message_id, uid, sequence, action, reason, event_id)
         values (?, 'invitation', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user.id,
        messageId,
        handled.uid ?? null,
        handled.sequence ?? null,
        handled.action,
        handled.reason ?? null,
        handled.eventId ?? null,
      );
    if (row.changes === 0) return;
    if (
      handled.action === "inserted" ||
      handled.action === "updated" ||
      handled.action === "cancelled"
    ) {
      writeAudit(db, {
        actor: `intake:${user.email}`,
        action: handled.action === "inserted" ? "create" : "update",
        entity: "calendar_event",
        recordId: Number(row.lastInsertRowid),
        after: {
          action: handled.action,
          messageId,
          uid: handled.uid,
          sequence: handled.sequence,
          eventId: handled.eventId,
        },
      });
    }
  })();
}

/**
 * Handle one message of the user's inbox. Returns null when it carries no
 * invitation this job acts on (nothing is recorded then). Throws when Stalwart
 * cannot answer: the caller retries the message later.
 */
export async function scanMessage(
  deps: ScanDeps,
  user: IntakeUser,
  messageId: string,
): Promise<Outcome | null> {
  const { db } = deps;
  if (alreadyHandled(db, user.id, messageId)) return null;
  const admin = deps.admin();
  const result = await readInvitation(
    admin,
    user.accountId,
    messageId,
    deps.authservId,
  );
  if (!result?.invitation) return null;
  const inv = result.invitation;
  if (inv.method !== "REQUEST" && inv.method !== "CANCEL") return null;

  const base = { uid: inv.uid, sequence: inv.sequence };
  const skip = (reason: string): Outcome => {
    record(db, user, messageId, { ...base, action: "skipped", reason });
    return { action: "skipped", reason };
  };
  if (!inv.verified) return skip("unverified");

  const copy = inv.localCopy;
  if (copy.state === "unknown") throw new Error("local copy unreadable");

  if (copy.state === "none") {
    if (inv.method === "CANCEL") return skip("no_local_copy");
    const calendars = await listCalendars(admin, user.accountId);
    const calendar =
      calendars.find((c) => c.isDefault === true) ?? calendars[0];
    if (!calendar) throw new Error("no calendar");
    const created = await createEvent(
      admin,
      user.accountId,
      invitationToEvent(inv, user.email, calendar.id),
    );
    record(db, user, messageId, {
      ...base,
      action: "inserted",
      eventId: created.id,
    });
    return { action: "inserted" };
  }

  if (copy.state === "newer") return skip("local_copy_newer");
  if (inv.method === "REQUEST" && copy.state === "same") {
    return skip("already_current");
  }
  const stored = copy.eventId
    ? await getEvent(admin, user.accountId, copy.eventId)
    : undefined;
  if (!stored) return skip("no_local_copy");
  if (organizerOf(stored) !== inv.organizer?.email.toLowerCase()) {
    return skip("organizer_mismatch");
  }

  if (inv.method === "CANCEL") {
    if (stored.status === "cancelled") return skip("already_cancelled");
    const updated = await updateEvent(admin, user.accountId, stored.id, {
      status: "cancelled",
      sequence: inv.sequence,
    });
    if (!updated) return skip("no_local_copy");
    record(db, user, messageId, {
      ...base,
      action: "cancelled",
      eventId: stored.id,
    });
    return { action: "cancelled" };
  }

  const updated = await updateEvent(
    admin,
    user.accountId,
    stored.id,
    invitationToPatch(inv, user.email),
  );
  if (!updated) return skip("no_local_copy");
  record(db, user, messageId, {
    ...base,
    action: "updated",
    eventId: stored.id,
  });
  return { action: "updated" };
}
