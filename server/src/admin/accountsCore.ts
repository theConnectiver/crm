import { z } from "zod";
import type { UserRole } from "../auth/users.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import type {
  Account,
  StalwartAdminClient,
  WithId,
} from "../stalwart/admin/index.ts";
import { getSharedBook, shareBookWith } from "../stalwart/sharedBook.ts";

export const accountSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  description: z.string().nullable(),
  quotaBytes: z.number().nullable(),
  usedBytes: z.number(),
  hasPassword: z.boolean(),
  createdAt: z.string(),
  /** False for a Stalwart account that has no CRM `users` row yet. */
  adopted: z.boolean(),
  role: z.enum(["super-admin", "user"]).nullable(),
  disabled: z.boolean(),
});
export type AccountView = z.infer<typeof accountSchema>;

type UserAccount = WithId<Extract<Account, { "@type": "User" }>>;
export const isUserAccount = (a: WithId<Account>): a is UserAccount =>
  a["@type"] === "User";

type CrmUser = { role: UserRole; disabled: boolean };

/**
 * What the CRM shows of an account. A projection: the credentials (hashes,
 * TOTP URL, app passwords) never leave this function, so no response and no
 * audit snapshot can carry them.
 */
export const toAccountView = (
  a: UserAccount,
  crm: CrmUser | undefined,
): AccountView => ({
  id: a.id,
  name: a.name,
  email: a.emailAddress.toLowerCase(),
  description: a.description,
  quotaBytes: a.quotas?.maxDiskQuota ?? null,
  usedBytes: a.usedDiskQuota ?? 0,
  hasPassword: Object.values(a.credentials ?? {}).some(
    (c) => c["@type"] === "Password",
  ),
  createdAt: a.createdAt,
  adopted: crm !== undefined,
  role: crm?.role ?? null,
  disabled: crm?.disabled ?? false,
});

export function crmUsersByAccount(db: Db): Map<string, CrmUser> {
  const rows = db
    .prepare("select stalwart_account_id, role, disabled_at from users")
    .all() as {
    stalwart_account_id: string;
    role: UserRole;
    disabled_at: number | null;
  }[];
  return new Map(
    rows.map((r) => [
      r.stalwart_account_id,
      { role: r.role, disabled: r.disabled_at !== null },
    ]),
  );
}

/**
 * The super-admin is the configured email and nobody else (one row, kept by
 * `ensureSuperAdmin` at login). Any other account is a plain user.
 */
export function roleFor(
  email: string,
  requested: UserRole | undefined,
  superAdminEmail: string,
): UserRole {
  if (email === superAdminEmail) return "super-admin";
  if (requested === "super-admin") {
    throw new HttpError(
      422,
      "Only the configured super-admin account can have that role.",
    );
  }
  return "user";
}

/** Create the `users` row of an account; false when the account already has one. */
export function ensureUserRow(
  db: Db,
  row: { accountId: string; email: string; role: UserRole },
): boolean {
  const known = db
    .prepare("select 1 from users where stalwart_account_id = ? or email = ?")
    .get(row.accountId, row.email);
  if (known) return false;
  db.prepare(
    "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, ?)",
  ).run(row.accountId, row.email, row.role, Date.now());
  return true;
}

/**
 * Share the CRM address book (C4) with an account. Nothing to do before the
 * book exists, or for the account that owns it. Granting twice changes nothing.
 */
export async function shareBookWithAccount(
  db: Db,
  admin: StalwartAdminClient,
  accountId: string,
): Promise<boolean> {
  const book = getSharedBook(db);
  if (!book || book.accountId === accountId) return false;
  await shareBookWith({
    admin,
    accountId: book.accountId,
    addressBookId: book.addressBookId,
    withAccountId: accountId,
  });
  return true;
}

/** The CRM side of a deleted account: its records go to the super-admin, its sessions end. */
export function removeUserRow(db: Db, accountId: string): void {
  db.transaction(() => {
    const user = db
      .prepare("select id from users where stalwart_account_id = ?")
      .get(accountId) as { id: number } | undefined;
    if (!user) return;
    const owner = db
      .prepare("select id from users where role = 'super-admin'")
      .get() as { id: number } | undefined;
    for (const table of [
      "contact_refs",
      "companies",
      "deals",
      "tasks",
      "contact_notes",
      "company_notes",
      "deal_notes",
      "custom_records",
    ]) {
      db.prepare(`update ${table} set owner_id = ? where owner_id = ?`).run(
        owner?.id ?? null,
        user.id,
      );
    }
    db.prepare("delete from sessions where subject = ?").run(accountId);
    db.prepare("delete from users where id = ?").run(user.id);
  })();
}
