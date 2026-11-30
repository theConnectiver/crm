// Mail filters (SV-Settings): the Sieve scripts of the account, through JMAP
// Sieve (RFC 9661, `SieveScript/*`) on the internal URL with the administration
// key. ManageSieve is not used. JMAP Sieve has one ACTIVE script per account
// and no order between scripts: the order of the rules is the order inside the
// script text, so there is no "reorder" route (reported in the PR, R14).

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { HttpError } from "../errors.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import { JmapProtocolError } from "../stalwart/errors.ts";
import {
  accountIdSchema,
  assertSet,
  auditFirst,
  clientOf,
  idSchema,
  settingsErrors,
  viaStalwart,
  type SettingsDeps,
} from "./shared.ts";

/** Largest script accepted, in bytes. */
export const SCRIPT_MAX_BYTES = 64 * 1024;
const SCRIPT_CONTENT_TYPE = "application/sieve";

const name = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .refine(
    (v) => ![...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127),
    "must not contain control characters",
  );
const content = z
  .string()
  .min(1)
  .max(SCRIPT_MAX_BYTES)
  .refine((v) => !v.includes("\u0000"), "must not contain a NUL character")
  .refine(
    (v) => Buffer.byteLength(v, "utf8") <= SCRIPT_MAX_BYTES,
    `must be at most ${SCRIPT_MAX_BYTES} bytes`,
  );

const filterOut = z.object({
  id: z.string(),
  name: z.string(),
  isActive: z.boolean(),
});
const filterDetailOut = filterOut.extend({ content: z.string() });
type Filter = z.infer<typeof filterOut>;

const createBody = z
  .object({ name, content, isActive: z.boolean().default(false) })
  .strict();
const updateBody = z.object({ name, content }).strict();
const activeBody = z.object({ isActive: z.boolean() }).strict();

const toFilter = (raw: unknown): Filter => {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (typeof o.id !== "string" || typeof o.name !== "string") {
    throw new JmapProtocolError("Invalid JMAP answer: SieveScript");
  }
  return { id: o.id, name: o.name, isActive: o.isActive === true };
};

async function getScripts(
  client: StalwartAdminClient,
  accountId: string,
  ids: string[] | null,
) {
  const answer = await client.settings("SieveScript/get", { accountId, ids });
  if (!Array.isArray(answer.list)) {
    throw new JmapProtocolError("Invalid JMAP answer: SieveScript/get");
  }
  return answer.list as Record<string, unknown>[];
}

/** One script of this account, or a 404: an id of another account is never found. */
async function getScript(
  client: StalwartAdminClient,
  accountId: string,
  id: string,
) {
  const [raw] = await getScripts(client, accountId, [id]);
  if (!raw) throw new HttpError(404, "Filter not found.");
  return raw;
}

/** Store the text as a blob and have Stalwart check it; a bad script is a 400. */
async function uploadChecked(
  client: StalwartAdminClient,
  accountId: string,
  text: string,
): Promise<string> {
  const { blobId } = await client.uploadBlob(
    accountId,
    new TextEncoder().encode(text),
    SCRIPT_CONTENT_TYPE,
  );
  const verdict = await client.settings("SieveScript/validate", {
    accountId,
    blobId,
  });
  const error = verdict.error as { description?: unknown } | null | undefined;
  if (error) {
    const why =
      typeof error.description === "string" ? `: ${error.description}` : "";
    throw new HttpError(
      400,
      `The filter script is not valid${why}`.slice(0, 300),
    );
  }
  return blobId;
}

export async function sieveRoutes(
  app: FastifyInstance,
  deps: SettingsDeps,
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["settings"];
  const base = "/api/settings/accounts/:accountId/filters";
  const accountParams = z.object({ accountId: accountIdSchema });
  const params = z.object({ accountId: accountIdSchema, filterId: idSchema });

  r.get(
    base,
    {
      schema: {
        tags,
        summary: "The mail filters (Sieve scripts) of the mailbox",
        params: accountParams,
        response: {
          200: z.object({ filters: z.array(filterOut) }),
          ...settingsErrors,
        },
      },
    },
    async (request) => ({
      filters: await viaStalwart(async () =>
        (
          await getScripts(clientOf(request), request.params.accountId, null)
        ).map(toFilter),
      ),
    }),
  );

  r.get(
    `${base}/:filterId`,
    {
      schema: {
        tags,
        summary: "One mail filter with its script text",
        params,
        response: { 200: filterDetailOut, ...settingsErrors },
      },
    },
    async (request) =>
      viaStalwart(async () => {
        const { accountId, filterId } = request.params;
        const client = clientOf(request);
        const raw = await getScript(client, accountId, filterId);
        const blobId = typeof raw.blobId === "string" ? raw.blobId : "";
        const { bytes } = await client.downloadBlob(
          accountId,
          blobId,
          SCRIPT_MAX_BYTES,
        );
        return {
          ...toFilter(raw),
          content: Buffer.from(bytes).toString("utf8"),
        };
      }),
  );

  r.post(
    base,
    {
      schema: {
        tags,
        summary:
          "Create a mail filter; the script is checked by Stalwart first. `isActive` makes it the active script",
        params: accountParams,
        body: createBody,
        response: { 201: filterOut, ...settingsErrors },
      },
    },
    async (request, reply) => {
      const { accountId } = request.params;
      const body = request.body;
      auditFirst(deps, request, {
        action: "create",
        entity: "sieve_script",
        after: { accountId, name: body.name, isActive: body.isActive },
      });
      const created = await viaStalwart(async () => {
        const client = clientOf(request);
        const blobId = await uploadChecked(client, accountId, body.content);
        const answer = await client.settings("SieveScript/set", {
          accountId,
          create: { new: { name: body.name, blobId } },
          ...(body.isActive ? { onSuccessActivateScript: "#new" } : {}),
        });
        assertSet(answer);
        const made = (
          answer.created as Record<string, { id?: unknown }> | undefined
        )?.new;
        if (typeof made?.id !== "string") {
          throw new JmapProtocolError("Invalid JMAP answer: SieveScript/set");
        }
        return toFilter(await getScript(client, accountId, made.id));
      });
      return reply.code(201).send(created);
    },
  );

  r.put(
    `${base}/:filterId`,
    {
      schema: {
        tags,
        summary: "Replace the name and the script text of a mail filter",
        params,
        body: updateBody,
        response: { 200: filterOut, ...settingsErrors },
      },
    },
    async (request) => {
      const { accountId, filterId } = request.params;
      const body = request.body;
      return viaStalwart(async () => {
        const client = clientOf(request);
        const before = toFilter(await getScript(client, accountId, filterId));
        auditFirst(deps, request, {
          action: "update",
          entity: "sieve_script",
          before: { accountId, id: filterId, name: before.name },
          after: { name: body.name },
        });
        const blobId = await uploadChecked(client, accountId, body.content);
        assertSet(
          await client.settings("SieveScript/set", {
            accountId,
            update: { [filterId]: { name: body.name, blobId } },
          }),
        );
        return toFilter(await getScript(client, accountId, filterId));
      });
    },
  );

  r.patch(
    `${base}/:filterId`,
    {
      schema: {
        tags,
        summary:
          "Enable or disable a mail filter. Only one script is active: enabling one disables the other",
        params,
        body: activeBody,
        response: { 200: filterOut, ...settingsErrors },
      },
    },
    async (request) => {
      const { accountId, filterId } = request.params;
      const { isActive } = request.body;
      return viaStalwart(async () => {
        const client = clientOf(request);
        const current = toFilter(await getScript(client, accountId, filterId));
        if (current.isActive === isActive) return current;
        auditFirst(deps, request, {
          action: "update",
          entity: "sieve_script",
          before: {
            accountId,
            id: filterId,
            name: current.name,
            isActive: current.isActive,
          },
          after: { isActive },
        });
        assertSet(
          await client.settings("SieveScript/set", {
            accountId,
            ...(isActive
              ? { onSuccessActivateScript: filterId }
              : { onSuccessDeactivateScript: true }),
          }),
        );
        return toFilter(await getScript(client, accountId, filterId));
      });
    },
  );

  r.delete(
    `${base}/:filterId`,
    {
      schema: {
        tags,
        summary: "Delete a mail filter (audited first, no confirmation step)",
        params,
        response: { 204: z.null(), ...settingsErrors },
      },
    },
    async (request, reply) => {
      const { accountId, filterId } = request.params;
      await viaStalwart(async () => {
        const client = clientOf(request);
        const current = toFilter(await getScript(client, accountId, filterId));
        // The audit entry comes first: if it cannot be written, nothing is destroyed.
        auditFirst(deps, request, {
          action: "delete",
          entity: "sieve_script",
          before: {
            accountId,
            id: filterId,
            name: current.name,
            isActive: current.isActive,
          },
        });
        assertSet(
          await client.settings("SieveScript/set", {
            accountId,
            destroy: [filterId],
            // RFC 9661: destroying the active script needs this flag.
            ...(current.isActive ? { onSuccessDeactivateScript: true } : {}),
          }),
        );
      });
      return reply.code(204).send(null);
    },
  );
}
