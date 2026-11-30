import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { findUserByEmail } from "../auth/users.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import {
  stalwartAs,
  toAdminErrorEnvelope,
  type StalwartAdminClient,
} from "../stalwart/admin/index.ts";

// Per-device app passwords (AP1). Stalwart owns them: the CRM creates, lists
// and revokes them through the administration API (`x:AppPassword`, scoped to
// one account with `accountId`) and never keeps one. The secret is in the
// answer to the create call and nowhere else: not in the database, not in the
// logs, not in any later read (lists ask for named properties, never `secret`).
// Who may touch which account is decided by the "own-account" policy of the guard.

const MAX_LISTED = 100;
const LISTED_PROPERTIES = ["description", "createdAt", "expiresAt"];

export type Device = {
  id: string;
  description: string;
  createdAt: string | null;
  expiresAt: string | null;
};

export type NewDevice = Device & { secret: string };

const text = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

export async function listDevices(
  admin: StalwartAdminClient,
  accountId: string,
): Promise<Device[]> {
  const { ids } = await admin.query("x:AppPassword", {
    accountId,
    limit: MAX_LISTED,
  });
  if (ids.length === 0) return [];
  const { list } = await admin.get("x:AppPassword", ids, {
    accountId,
    properties: LISTED_PROPERTIES,
  });
  return list
    .map((row) => ({
      id: row.id,
      description: text(row.description) ?? "",
      createdAt: text(row.createdAt),
      expiresAt: text(row.expiresAt),
    }))
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export async function createDevice(
  admin: StalwartAdminClient,
  accountId: string,
  description: string,
): Promise<NewDevice> {
  const { created } = await admin.set("x:AppPassword", {
    accountId,
    create: { device: { description } },
  });
  const made = created["device"];
  const id = text(made?.id);
  const secret = text(made?.secret);
  if (!id || !secret) {
    throw new HttpError(502, "Stalwart did not return the new app password.");
  }
  return {
    id,
    description,
    createdAt: text(made?.createdAt),
    expiresAt: null,
    secret,
  };
}

/** False when the account has no such app password. */
export async function revokeDevice(
  admin: StalwartAdminClient,
  accountId: string,
  passwordId: string,
): Promise<boolean> {
  const { notFound } = await admin.get("x:AppPassword", [passwordId], {
    accountId,
    properties: ["description"],
  });
  if (notFound.length > 0) return false;
  await admin.set("x:AppPassword", { accountId, destroy: [passwordId] });
  return true;
}

// Ids come from Stalwart (short tokens); the test app also uses e-mail-like ones.
const id = z.string().regex(/^[A-Za-z0-9_.@+-]{1,128}$/, "Invalid id");
const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  422: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
  502: errorBodySchema,
  503: errorBodySchema,
  504: errorBodySchema,
};
const deviceSchema = z.object({
  id: z.string(),
  description: z.string(),
  createdAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
});

function fail(error: unknown): never {
  if (error instanceof HttpError) throw error;
  const { code, httpStatus, message } = toAdminErrorEnvelope(error).error;
  if (httpStatus === 422) throw new HttpError(422, message);
  throw new HttpError(httpStatus, `App passwords are unavailable (${code}).`);
}

export async function appPasswordRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["phones"];
  const admin = (request: FastifyRequest) => stalwartAs(request.actor!);
  const account = z.object({
    accountId: id.describe("Stalwart account id"),
  });

  r.get(
    "/api/phones/account",
    {
      config: { policy: "session" },
      schema: {
        tags,
        summary: "The signed-in user's own Stalwart account",
        response: {
          200: z.object({ accountId: z.string(), email: z.string() }),
          ...errors,
        },
      },
    },
    async (request) => {
      const user = findUserByEmail(db, request.session!.email);
      if (!user) throw new HttpError(404, "Account not found.");
      return { accountId: user.stalwartAccountId, email: user.email };
    },
  );

  // The guard's "own-account" policy: `:accountId` must be the caller's own
  // account, unless the caller is the super-admin.
  const scoped = { config: { policy: "own-account" as const } };

  r.get(
    "/api/phones/app-passwords/:accountId",
    {
      ...scoped,
      schema: {
        tags,
        summary: "List the app passwords (devices) of an account",
        description:
          "Name and creation date only. The secret is never returned after creation.",
        params: account,
        response: { 200: z.array(deviceSchema), ...errors },
      },
    },
    async (request) => {
      try {
        return await listDevices(admin(request), request.params.accountId);
      } catch (error) {
        return fail(error);
      }
    },
  );

  r.post(
    "/api/phones/app-passwords/:accountId",
    {
      ...scoped,
      schema: {
        tags,
        summary: "Create an app password for one device",
        description:
          "The `secret` is in this answer only; Stalwart holds it, the CRM keeps nothing.",
        params: account,
        body: z
          .object({
            description: z
              .string()
              .trim()
              .min(1, "Device name is required")
              .max(100),
          })
          .strict(),
        response: {
          201: deviceSchema.extend({ secret: z.string() }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      try {
        const made = await createDevice(
          admin(request),
          request.params.accountId,
          request.body.description,
        );
        void reply.header("cache-control", "no-store");
        return reply.code(201).send(made);
      } catch (error) {
        return fail(error);
      }
    },
  );

  r.delete(
    "/api/phones/app-passwords/:accountId/:passwordId",
    {
      ...scoped,
      schema: {
        tags,
        summary: "Revoke an app password",
        description: "The device's next sync is refused.",
        params: account.extend({ passwordId: id }),
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      try {
        const { accountId, passwordId } = request.params;
        if (!(await revokeDevice(admin(request), accountId, passwordId))) {
          throw new HttpError(404, "App password not found.");
        }
        return reply.code(204).send(null);
      } catch (error) {
        return fail(error);
      }
    },
  );
}
