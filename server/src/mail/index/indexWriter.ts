import { isMailIndexerActor } from "../../auth/guard.ts";
import type { mailIndexerActor } from "./authorizeMailIndexer.ts";
import type { Db } from "../../db/open.ts";
import { normalizeAddress } from "../../contacts/addresses.ts";
import {
  mailScope,
  MAX_SUBJECT,
  type Direction,
  type PartyRole,
} from "./mailScope.ts";

/** What a feed hands over for one message: headers only, never a body. */
export type MailHeaders = {
  emailId: string;
  threadId?: string | null;
  receivedAt: number;
  direction: Direction;
  mailboxRole?: string | null;
  subject?: string | null;
  hasAttachment?: boolean;
  senderVerified?: boolean | null;
  /** True while the message lacks the $seen keyword (HUB-7). */
  unread?: boolean;
  from?: string[];
  to?: string[];
  cc?: string[];
};

/**
 * The writer of the index. It needs the Actor of the mail indexer, and writes
 * only for the user it is given. Re-writing a message replaces it (idempotent).
 */
export function createIndexWriter(
  db: Db,
  actor: ReturnType<typeof mailIndexerActor>,
) {
  if (!isMailIndexerActor(actor)) {
    throw new TypeError("The index writer needs the mail indexer Actor");
  }
  const scope = mailScope(db);
  return {
    upsert(userId: number, messages: MailHeaders[]): void {
      scope.upsertMessages(
        userId,
        messages.map((m) => {
          const parties: { role: PartyRole; address: string }[] = [];
          for (const [role, list] of [
            ["from", m.from],
            ["to", m.to],
            ["cc", m.cc],
          ] as const) {
            for (const raw of list ?? []) {
              const address = normalizeAddress(raw);
              if (address !== "") parties.push({ role, address });
            }
          }
          return {
            emailId: m.emailId,
            threadId: m.threadId ?? null,
            receivedAt: m.receivedAt,
            direction: m.direction,
            mailboxRole: m.mailboxRole ?? null,
            subject: (m.subject ?? "").slice(0, MAX_SUBJECT),
            hasAttachment: m.hasAttachment === true,
            senderVerified: m.senderVerified ?? null,
            unread: m.unread === true,
            parties,
          };
        }),
      );
    },
    remove(userId: number, emailIds: string[]): void {
      scope.deleteMessages(userId, emailIds);
    },
  };
}
