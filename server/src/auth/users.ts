import type { Db } from "../db/open.ts";

export type UserRole = "super-admin" | "user";
export type User = {
  stalwartAccountId: string;
  email: string;
  role: UserRole;
  /** Set when the super-admin disabled the account (AD3). */
  disabled: boolean;
};

export function findUserByEmail(db: Db, email: string): User | undefined {
  return findUser(db, "email", email.trim().toLowerCase());
}

export function findUserByAccountId(
  db: Db,
  accountId: string,
): User | undefined {
  return findUser(db, "stalwart_account_id", accountId);
}

function findUser(
  db: Db,
  column: "email" | "stalwart_account_id",
  value: string,
): User | undefined {
  const row = db
    .prepare(
      `select stalwart_account_id, email, role, disabled_at from users where ${column} = ?`,
    )
    .get(value) as
    | {
        stalwart_account_id: string;
        email: string;
        role: UserRole;
        disabled_at: number | null;
      }
    | undefined;
  return (
    row && {
      stalwartAccountId: row.stalwart_account_id,
      email: row.email,
      role: row.role,
      disabled: row.disabled_at !== null,
    }
  );
}

/**
 * The super admin is set by configuration: the configured email gets the
 * role, any other holder of it loses it. Runs at each successful login (idempotent).
 */
export function ensureSuperAdmin(
  db: Db,
  admin: { email: string; accountId: string },
  now: number,
): void {
  const email = admin.email.trim().toLowerCase();
  db.transaction(() => {
    db.prepare(
      "update users set role = 'user' where role = 'super-admin' and email != ?",
    ).run(email);
    const existing = db
      .prepare("select id from users where email = ?")
      .get(email);
    if (existing) {
      db.prepare("update users set role = 'super-admin' where email = ?").run(
        email,
      );
    } else {
      db.prepare(
        "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'super-admin', ?)",
      ).run(admin.accountId, email, now);
    }
    // Rows the migration could not assign (the super-admin did not exist yet,
    // P1) go to the super-admin. Idempotent: only unowned rows are touched.
    const owner = db
      .prepare("select id from users where role = 'super-admin'")
      .get() as { id: number };
    for (const table of [
      "contact_refs",
      "companies",
      "deals",
      "tasks",
      "contact_notes",
      "company_notes",
      "deal_notes",
    ]) {
      db.prepare(`update ${table} set owner_id = ? where owner_id is null`).run(
        owner.id,
      );
    }
  })();
}
