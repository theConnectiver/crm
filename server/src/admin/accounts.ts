import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import {
  accountSchema,
  crmUsersByAccount,
  ensureUserRow,
  isUserAccount,
  removeUserRow,
  roleFor,
  shareBookWithAccount,
  toAccountView,
  type AccountView,
} from "./accountsCore.ts";
import { adminErrors, stalwartId } from "./domains.ts";
import { purgeEventIndexOf } from "../calendar/eventIndexPurge.ts";
import { purgeMailIndexOf } from "../mail/index/purge.ts";
import { adminClient, notFound, viaStalwart } from "./shared.ts";

const ENTITY = "stalwart_account";
const LOCAL_PART = /^[a-z0-9]([a-z0-9._+-]{0,62}[a-z0-9])?$/;

/** A credential key that no credential of the account uses. */
const nextKey = (keys: string[]): number =>
  Math.max(-1, ...keys.map(Number).filter(Number.isInteger)) + 1;

/** Shortest password the super-admin can set (access-control review). */
const MIN_PASSWORD = 15;
const password = z.string().min(MIN_PASSWORD).max(256);

/**
 * Stalwart has no "disabled" flag on an account, so disabling cuts the
 * secondary credentials instead: app passwords and API keys are the access
 * that outlives a CRM session. A patch that removes each one.
 */
const secondaryCredentialRemovals = (
  credentials: Record<string, { "@type": string }> | undefined,
): Record<string, null> =>
  Object.fromEntries(
    Object.entries(credentials ?? {})
      .filter(
        ([, c]) => c["@type"] === "AppPassword" || c["@type"] === "ApiKey",
      )
      .map(([key]) => [`credentials/${key}`, null]),
  );

const idParams = z.object({ id: stalwartId });
const quota = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const createBody = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(LOCAL_PART, "must be the part of the address before the @"),
  domainId: stalwartId,
  description: z.string().max(200).nullable().optional(),
  quotaBytes: quota.optional(),
  role: z.enum(["user", "super-admin"]).optional(),
  // Chosen by the super-admin only. Forwarded to Stalwart, never kept here.
  password,
});
const patchBody = z
  .object({
    description: z.string().max(200).nullable().optional(),
    quotaBytes: quota.nullable().optional(),
    disabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "at least one field is required");
const passwordBody = z.object({ password });
const adoptBody = z.object({
  accountIds: z.array(stalwartId).max(200).optional(),
});
const adoptResult = z.object({
  adopted: z.array(accountSchema),
  alreadyAdopted: z.array(z.string()),
});

/**
 * Accounts of the platform (AD3): the Stalwart account and its CRM `users` row
 * together. Super-admin only (guard policy "super-admin"). The password is set
 * by the super-admin, goes to Stalwart and nowhere else: not in the database,
 * the audit log, a response or a log line.
 */
export async function accountRoutes(
  app: FastifyInstance,
  {
    db,
    actorOf,
    superAdminEmail,
  }: {
    db: Db;
    actorOf: (request: FastifyRequest) => string | null;
    superAdminEmail: string;
  },
): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["admin"];

  const loadRaw = async (request: FastifyRequest, id: string) => {
    const { list } = await viaStalwart(() =>
      adminClient(request).get("x:Account", [id]),
    );
    const found = list[0];
    if (!found || !isUserAccount(found)) throw notFound("Account");
    return found;
  };
  // The super-admin and the caller's own account can be neither deleted nor
  // disabled. Decided from the CRM database alone, so Stalwart is not reached.
  const refuseProtected = (request: FastifyRequest, id: string) => {
    const row = db
      .prepare("select email, role from users where stalwart_account_id = ?")
      .get(id) as { email: string; role: string } | undefined;
    if (
      row?.role === "super-admin" ||
      row?.email.toLowerCase() === superAdminEmail.toLowerCase() ||
      (request.principal?.kind === "session" &&
        request.principal.subject === id)
    ) {
      throw new HttpError(
        422,
        "The super-admin account and your own account cannot be deleted or disabled.",
      );
    }
  };
  const view = async (request: FastifyRequest, id: string) =>
    toAccountView(await loadRaw(request, id), crmUsersByAccount(db).get(id));

  r.get(
    "/api/admin/accounts",
    {
      schema: {
        tags,
        summary: "List the accounts, with the CRM role of each",
        response: { 200: z.array(accountSchema), ...adminErrors },
      },
    },
    async (request) => {
      const admin = adminClient(request);
      const { list } = await viaStalwart(async () => {
        const { ids } = await admin.query("x:Account");
        return admin.get("x:Account", ids);
      });
      const users = crmUsersByAccount(db);
      return list
        .filter(isUserAccount)
        .map((a) => toAccountView(a, users.get(a.id)))
        .sort((a, b) => a.email.localeCompare(b.email));
    },
  );

  r.get(
    "/api/admin/accounts/:id",
    {
      schema: {
        tags,
        summary: "One account",
        params: idParams,
        response: { 200: accountSchema, ...adminErrors },
      },
    },
    async (request) => view(request, request.params.id),
  );

  r.post(
    "/api/admin/accounts",
    {
      schema: {
        tags,
        summary:
          "Create an account: Stalwart account with a password chosen by the super-admin, CRM user row, shared address book",
        body: createBody,
        response: { 201: accountSchema, ...adminErrors },
      },
    },
    async (request, reply) => {
      const { name, domainId, description, quotaBytes, password } =
        request.body;
      const admin = adminClient(request);
      // Refuse a wrong role before anything is created on Stalwart.
      const { list: domains } = await viaStalwart(() =>
        admin.get("x:Domain", [domainId]),
      );
      if (!domains[0]) throw notFound("Domain");
      const role = roleFor(
        `${name}@${domains[0].name}`.toLowerCase(),
        request.body.role,
        superAdminEmail,
      );
      const { created } = await viaStalwart(() =>
        admin.set("x:Account", {
          create: {
            new: {
              "@type": "User",
              name,
              domainId,
              roles: { "@type": "User" },
              credentials: { "0": { "@type": "Password", secret: password } },
              ...(description !== undefined ? { description } : {}),
              ...(quotaBytes !== undefined
                ? { quotas: { maxDiskQuota: quotaBytes } }
                : {}),
            },
          },
        }),
      );
      const id = created["new"]?.id;
      if (typeof id !== "string") throw notFound("Created account");
      const account = await loadRaw(request, id);
      const email = account.emailAddress.toLowerCase();
      db.transaction(() => {
        ensureUserRow(db, { accountId: id, email, role });
        writeAudit(db, {
          actor: actorOf(request),
          action: "create",
          entity: ENTITY,
          recordId: 0,
          after: toAccountView(account, { role, disabled: false }),
        });
      })();
      // The account exists from here on: if sharing fails, "adopt" with this
      // account id repeats the missing step.
      await viaStalwart(() => shareBookWithAccount(db, admin, id));
      return reply.code(201).send(await view(request, id));
    },
  );

  r.post(
    "/api/admin/accounts/adopt",
    {
      schema: {
        tags,
        summary:
          "Adopt Stalwart accounts that have no CRM user row (all of them, or the listed ids): create the row and share the address book. Repeating it changes nothing.",
        body: adoptBody,
        response: { 200: adoptResult, ...adminErrors },
      },
    },
    async (request) => {
      const admin = adminClient(request);
      const wanted = request.body.accountIds;
      const { list } = await viaStalwart(async () => {
        const { ids } = await admin.query("x:Account");
        return admin.get("x:Account", ids);
      });
      const users = crmUsersByAccount(db);
      const accounts = list.filter(isUserAccount);
      const known = new Set(accounts.map((a) => a.id));
      for (const id of wanted ?? []) {
        if (!known.has(id)) throw notFound(`Account ${id}`);
      }
      const targets = accounts.filter((a) =>
        wanted ? wanted.includes(a.id) : !users.has(a.id),
      );
      const adopted: AccountView[] = [];
      const alreadyAdopted: string[] = [];
      for (const account of targets) {
        const email = account.emailAddress.toLowerCase();
        const role = roleFor(email, undefined, superAdminEmail);
        const isNew = db.transaction(() => {
          const created = ensureUserRow(db, {
            accountId: account.id,
            email,
            role,
          });
          if (created) {
            writeAudit(db, {
              actor: actorOf(request),
              action: "create",
              entity: ENTITY,
              recordId: 0,
              cause: "adopted",
              after: toAccountView(account, { role, disabled: false }),
            });
          }
          return created;
        })();
        // Always: an interrupted run may have left the row without the sharing.
        await viaStalwart(() => shareBookWithAccount(db, admin, account.id));
        if (isNew) {
          adopted.push(
            toAccountView(account, crmUsersByAccount(db).get(account.id)),
          );
        } else alreadyAdopted.push(account.id);
      }
      return { adopted, alreadyAdopted };
    },
  );

  r.patch(
    "/api/admin/accounts/:id",
    {
      schema: {
        tags,
        summary: "Edit an account: description, quota, disabled",
        params: idParams,
        body: patchBody,
        response: { 200: accountSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { id } = request.params;
      const { description, quotaBytes, disabled } = request.body;
      if (disabled === true) refuseProtected(request, id);
      const before = await view(request, id);
      if (disabled !== undefined && !before.adopted) {
        throw new HttpError(
          422,
          "This account has no CRM user yet: adopt it first.",
        );
      }
      const patch: Record<string, unknown> = {
        ...(description !== undefined ? { description } : {}),
        ...(quotaBytes !== undefined
          ? { "quotas/maxDiskQuota": quotaBytes }
          : {}),
      };
      if (Object.keys(patch).length > 0) {
        await viaStalwart(() =>
          adminClient(request).set("x:Account", { update: { [id]: patch } }),
        );
      }
      if (disabled === true) {
        // The audit entry first, then the access is cut on Stalwart.
        writeAudit(db, {
          actor: actorOf(request),
          action: "update",
          entity: ENTITY,
          recordId: 0,
          cause: `app-passwords-revoked:${id}`,
        });
        const removals = secondaryCredentialRemovals(
          (await loadRaw(request, id)).credentials,
        );
        if (Object.keys(removals).length > 0) {
          await viaStalwart(() =>
            adminClient(request).set("x:Account", {
              update: { [id]: removals },
            }),
          );
        }
      }
      if (disabled !== undefined) {
        db.transaction(() => {
          db.prepare(
            "update users set disabled_at = ? where stalwart_account_id = ?",
          ).run(disabled ? Date.now() : null, id);
          if (disabled) {
            db.prepare("delete from sessions where subject = ?").run(id);
            purgeMailIndexOf(db, id);
            purgeEventIndexOf(db, id);
          }
        })();
      }
      const after = await view(request, id);
      writeAudit(db, {
        actor: actorOf(request),
        action: "update",
        entity: ENTITY,
        recordId: 0,
        before,
        after,
      });
      return after;
    },
  );

  r.post(
    "/api/admin/accounts/:id/password",
    {
      // A password reset is session-only: no token, whatever its scopes.
      config: { policy: "super-admin-session" },
      schema: {
        tags,
        summary:
          "Set or reset the password of an account (super-admin only). It goes to Stalwart and is never stored or logged by the CRM. Ends the account's sessions.",
        params: idParams,
        body: passwordBody,
        response: { 204: z.null(), ...adminErrors },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const account = await loadRaw(request, id);
      const credentials = Object.entries(account.credentials ?? {});
      const existing = credentials.find(([, c]) => c["@type"] === "Password");
      // Only the secret changes: the credential keeps its id and its TOTP.
      // App passwords and API keys are revoked in the same call.
      const revoked = secondaryCredentialRemovals(account.credentials);
      const patch = existing
        ? {
            [`credentials/${existing[0]}/secret`]: request.body.password,
            ...revoked,
          }
        : {
            [`credentials/${nextKey(credentials.map(([k]) => k))}`]: {
              "@type": "Password",
              secret: request.body.password,
            },
            ...revoked,
          };
      await viaStalwart(() =>
        adminClient(request).set("x:Account", { update: { [id]: patch } }),
      );
      db.prepare("delete from sessions where subject = ?").run(id);
      writeAudit(db, {
        actor: actorOf(request),
        action: "update",
        entity: ENTITY,
        recordId: 0,
        cause: `password-set:${id}`,
      });
      return reply.code(204).send(null);
    },
  );

  r.delete(
    "/api/admin/accounts/:id",
    {
      schema: {
        tags,
        summary:
          "Delete an account (audited with a snapshot, no confirmation). Its CRM records go to the super-admin.",
        params: idParams,
        response: { 204: z.null(), ...adminErrors },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      refuseProtected(request, id);
      const snapshot = await view(request, id);
      const actor = actorOf(request);
      // The audit entry comes first: if it cannot be written, nothing is destroyed.
      writeAudit(db, {
        actor,
        action: "delete",
        entity: ENTITY,
        recordId: 0,
        before: snapshot,
      });
      try {
        await viaStalwart(() =>
          adminClient(request).set("x:Account", { destroy: [id] }),
        );
      } catch (error) {
        writeAudit(db, {
          actor,
          action: "update",
          entity: ENTITY,
          recordId: 0,
          cause: `delete-failed:${id}`,
        });
        throw error;
      }
      removeUserRow(db, id);
      return reply.code(204).send(null);
    },
  );
}
