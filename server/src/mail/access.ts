// Which mailboxes the switcher offers. The decision on a route is the guard's
// (`own-account`, auth/policy.ts); this file only builds the list.

import type { FastifyRequest } from "fastify";
import type { Db } from "../db/open.ts";
import { isUserAccount } from "../admin/accountsCore.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";

/** The guard's Actor, named through the request so no code imports auth/actor. */
export type Actor = NonNullable<FastifyRequest["actor"]>;

export type MailAccount = { accountId: string; email: string };

type Row = { stalwart_account_id: string; email: string };

/**
 * The accounts this actor may switch between. A user gets themselves. The
 * super-admin gets every user account Stalwart holds, read live: an account
 * created tomorrow shows up with no change here, adopted by the CRM or not.
 * Groups and mailing lists have no mailbox and are left out.
 */
export async function listMailAccounts(
  db: Db,
  actor: Actor,
  admin: () => StalwartAdminClient,
): Promise<MailAccount[]> {
  if (actor.role !== "super-admin") {
    const rows = db
      .prepare(
        "select stalwart_account_id, email from users where stalwart_account_id = ?",
      )
      .all(actor.subject) as Row[];
    return rows.map((r) => ({
      accountId: r.stalwart_account_id,
      email: r.email,
    }));
  }
  const client = admin();
  const { ids } = await client.query("x:Account");
  if (ids.length === 0) return [];
  const { list } = await client.get("x:Account", ids);
  return list
    .filter(isUserAccount)
    .map((a) => ({ accountId: a.id, email: a.emailAddress.toLowerCase() }))
    .sort((a, b) => a.email.localeCompare(b.email));
}
