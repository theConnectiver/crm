// iMIP invitations to outside guests (CAL-3, ADR-013, decision D-I6).
//
// Stalwart invites the guests it hosts after the CalDAV `PUT`; whether it also
// mails outside guests is not proven (docs/OPERATIONS.md, "iMIP gap"). The CRM
// therefore sends its own `METHOD:REQUEST` mail, but never alone: each create
// or update that names outside guests holds ONE send in the approval queue
// (approvals/gate.ts `hold`). Only the owner's approval runs it. A refusal
// sends nothing. There is no route that sends: no anonymous (or any direct)
// path can trigger mail.

import { writeAudit } from "../audit.ts";
import type { Gate, InternalHandler } from "../approvals/gate.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import { listIdentities } from "../mail/submit/identities.ts";
import { parseSetFailures } from "../stalwart/client.ts";
import { type StalwartAdminClient } from "../stalwart/admin/index.ts";
import { createAppointments, type AppointmentView } from "./appointments.ts";
import { buildIcs, type IcsEvent } from "./ics.ts";

export const IMIP_KEY = "internal:calendar-imip";

type HeldBody = { accountId: string; uid: string; recipients: string[] };

const isHeldBody = (v: unknown): v is HeldBody =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as HeldBody).accountId === "string" &&
  typeof (v as HeldBody).uid === "string" &&
  Array.isArray((v as HeldBody).recipients);

/** Hold the invitation send for the outside guests of this appointment; null when there is none. */
export function holdImip(
  db: Db,
  gate: Gate,
  view: AppointmentView,
): { pendingActionId: number; recipients: string[] } | null {
  const recipients = view.participants
    .filter((p) => !p.internal && p.status === "needs-action")
    .map((p) => p.email);
  if (recipients.length === 0 || view.status === "cancelled") return null;
  const user = db
    .prepare("select id from users where stalwart_account_id = ?")
    .get(view.accountId) as { id: number } | undefined;
  if (!user) return null;
  const held = gate.hold({
    userId: user.id,
    key: IMIP_KEY,
    body: { accountId: view.accountId, uid: view.uid, recipients },
    summary: `Envoyer l'invitation « ${view.title.slice(0, 80)} » à ${recipients.join(", ")}`,
    risk: "high",
  });
  return held ? { pendingActionId: held.id, recipients } : null;
}

const CRLF = "\r\n";

/** Submit one REQUEST mail from the organizer's own identity. */
async function submitRequest(
  admin: StalwartAdminClient,
  accountId: string,
  event: IcsEvent,
  to: string,
): Promise<void> {
  const identity = (await listIdentities(admin, accountId)).find(
    (i) => i.email.toLowerCase() === event.organizer.email,
  );
  if (!identity)
    throw new HttpError(409, "No sender identity for the organizer.");
  const boxes = (await admin.mail("Mailbox/get", {
    accountId,
    ids: null,
    properties: ["id", "role"],
  })) as { list?: { id: string; role: string | null }[] };
  const drafts = boxes.list?.find((b) => b.role === "drafts")?.id;
  const sent = boxes.list?.find((b) => b.role === "sent")?.id;
  if (!drafts || !sent)
    throw new HttpError(409, "The mailbox has no Drafts or Sent folder.");
  const ics = buildIcs(event, new Date(), "REQUEST").replaceAll(CRLF, "\n");
  const blob = await admin.uploadBlob(
    accountId,
    new TextEncoder().encode(ics.replaceAll("\n", CRLF)),
    "text/calendar",
  );
  const created = await admin.mail("Email/set", {
    accountId,
    create: {
      m: {
        mailboxIds: { [drafts]: true },
        keywords: { $draft: true, $seen: true },
        from: [{ name: identity.name || null, email: identity.email }],
        to: [{ name: null, email: to }],
        subject: `Invitation : ${event.title}`,
        bodyStructure: {
          type: "multipart/alternative",
          subParts: [
            { partId: "text", type: "text/plain" },
            { blobId: blob.blobId, type: "text/calendar" },
          ],
        },
        bodyValues: {
          text: {
            value: `Vous êtes invité(e) à : ${event.title}\nDébut : ${event.start}\nFin : ${event.end}\n`,
          },
        },
      },
    },
  });
  const made = (created.created as Record<string, { id?: unknown }> | undefined)
    ?.m;
  if (parseSetFailures(created.notCreated).m || typeof made?.id !== "string") {
    throw new HttpError(502, "The invitation could not be prepared.");
  }
  const answer = await admin.submission("EmailSubmission/set", {
    accountId,
    create: {
      s: {
        identityId: identity.id,
        emailId: made.id,
        envelope: {
          mailFrom: { email: identity.email },
          rcptTo: [{ email: to }],
        },
      },
    },
    onSuccessUpdateEmail: {
      "#s": {
        "keywords/$draft": null,
        [`mailboxIds/${drafts}`]: null,
        [`mailboxIds/${sent}`]: true,
      },
    },
  });
  if (parseSetFailures(answer.notCreated).s) {
    throw new HttpError(502, "The invitation was refused by the mail server.");
  }
}

/** The handler that runs once the owner approves; each recipient is claimed in `imip_sends` before sending. */
export function imipHandler(db: Db, now: () => number): InternalHandler {
  return async ({ actionId, body, admin, approvedBy }) => {
    if (!isHeldBody(body)) return { status: 400, body: "Invalid held send." };
    const event = await createAppointments(db, admin).event(
      body.accountId,
      body.uid,
    );
    if (event.status === "cancelled") {
      return { status: 409, body: "The appointment is cancelled." };
    }
    // Only people still on the event, and never an internal address.
    const internal = new Set(
      (db.prepare("select email from users").all() as { email: string }[]).map(
        (u) => u.email.toLowerCase(),
      ),
    );
    const guests = new Set(
      event.attendees.map((a) => a.email).filter((e) => !internal.has(e)),
    );
    const sentTo: string[] = [];
    const failed: string[] = [];
    for (const to of body.recipients.map((r) => r.toLowerCase())) {
      if (!guests.has(to)) continue;
      const claim = db
        .prepare(
          `insert into imip_sends (uid, sequence, recipient, pending_action_id, created_at)
           values (?, ?, ?, ?, ?) on conflict do nothing`,
        )
        .run(event.uid, event.sequence, to, actionId, now());
      if (claim.changes !== 1) continue; // already sent (or being sent): exactly once
      try {
        await submitRequest(admin, body.accountId, event, to);
        db.prepare(
          "update imip_sends set status = 'sent', sent_at = ? where uid = ? and sequence = ? and recipient = ?",
        ).run(now(), event.uid, event.sequence, to);
        writeAudit(db, {
          actor: approvedBy,
          action: "create",
          entity: "imip_sends",
          recordId: actionId,
          after: { uid: event.uid, sequence: event.sequence, recipient: to },
        });
        sentTo.push(to);
      } catch {
        db.prepare(
          "update imip_sends set status = 'failed' where uid = ? and sequence = ? and recipient = ?",
        ).run(event.uid, event.sequence, to);
        failed.push(to);
      }
    }
    return {
      status: failed.length > 0 ? 502 : 200,
      body: JSON.stringify({ sent: sentTo, failed }),
    };
  };
}
