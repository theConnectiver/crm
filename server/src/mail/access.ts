// Which mailboxes the switcher offers. The decision on a route is the guard's
// (`own-account`, auth/policy.ts); this file only builds the list.

import type { FastifyRequest } from "fastify";
import type { Db } from "../db/open.ts";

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
