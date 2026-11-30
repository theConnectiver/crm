// Who may reach which mailbox. The administration key can read any Stalwart
// account (V1 B(a)), so this file is the barrier: a user reaches their own
// account only; the super-admin reaches the accounts of CRM users.

import type { FastifyRequest } from "fastify";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";

/** The guard's Actor, named through the request so no code imports auth/actor. */
export type Actor = NonNullable<FastifyRequest["actor"]>;

export type MailAccount = { accountId: string; email: string };

type Row = { stalwart_account_id: string; email: string };

const toAccount = (row: Row): MailAccount => ({
  accountId: row.stalwart_account_id,
  email: row.email,
});

/** The accounts this actor may switch between: themselves, or every CRM user for the super-admin. */
export function listMailAccounts(db: Db, actor: Actor): MailAccount[] {
  const rows =
    actor.role === "super-admin"
      ? (db
          .prepare(
            "select stalwart_account_id, email from users order by email",
          )
          .all() as Row[])
      : (db
          .prepare(
            "select stalwart_account_id, email from users where stalwart_account_id = ?",
          )
          .all(actor.subject) as Row[]);
  return rows.map(toAccount);
}

/**
 * The account a request targets: its own when `requested` is absent. Another
 * account is 403 for a user, and 404 for the super-admin when it is not a CRM user.
 */
export function resolveMailAccount(
  db: Db,
  actor: Actor,
  requested?: string,
): string {
  if (requested === undefined || requested === actor.subject) {
    return actor.subject;
  }
  if (actor.role !== "super-admin") {
    throw new HttpError(403, "You can only open your own mailbox.");
  }
  const found = db
    .prepare("select 1 from users where stalwart_account_id = ?")
    .get(requested);
  if (!found) throw new HttpError(404, "Unknown mailbox account.");
  return requested;
}
