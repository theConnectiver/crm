import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../../auth/policy.ts";
import type { Db } from "../../db/open.ts";
import { HttpError } from "../../errors.ts";
import { stalwartAs } from "../../stalwart/admin/index.ts";
import { JmapAuthError, JmapHttpError } from "../../stalwart/errors.ts";
import {
  DEFAULT_PAGE,
  MAX_PAGE,
  SORT_PROPERTIES,
  downloadBlob,
  getEmails,
  queryEmails,
} from "../jmap/email.ts";
import { followReadState } from "../feed/readState.ts";
import { MESSAGE_ACTIONS, applyMessageAction } from "../jmap/messageActions.ts";
import { listMailAccounts } from "../access.ts";
import { listMailboxes } from "../jmap/mailbox.ts";
import { accountIdSchema, actorOf, errors, viaStalwart } from "./mailboxes.ts";

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");

const addressSchema = z.object({
  name: z.string().nullable(),
  email: z.string(),
});

const messageSchema = z.object({
  id: z.string(),
  threadId: z.string().nullable(),
  mailboxIds: z.record(z.string(), z.boolean()),
  keywords: z.record(z.string(), z.boolean()),
  from: z.array(addressSchema),
  subject: z.string(),
  /** Plain-text preview. The list never carries HTML. */
  preview: z.string(),
  receivedAt: z.string().nullable(),
  size: z.number(),
  hasAttachment: z.boolean(),
});

const pageSchema = z.object({
  total: z.number(),
  position: z.number(),
  items: z.array(messageSchema),
});

const actionBody = z.object({
  ids: z.array(idSchema).min(1).max(MAX_PAGE),
  action: z.enum(MESSAGE_ACTIONS),
  mailboxId: idSchema.optional().describe("Target folder, for `move` only"),
});

const actionResult = z.object({
  updated: z.array(z.string()),
  failed: z.array(
    z.object({ id: z.string(), type: z.string(), message: z.string() }),
  ),
});

/** A boolean flag in a query string: only `true` turns it on. */
const flagParam = z
  .enum(["true", "false"])
  .optional()
  .transform((v) => v === "true");

/** ISO 8601 instant (`2026-01-31T23:59:59Z`), the JMAP UTCDate the filter needs. */
const instantParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, "Invalid date-time")
  .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date-time")
  .optional();

/** A free-text filter: trimmed, never empty, no control characters. */
const textParam = z
  .string()
  .max(200)
  .transform((v) => v.trim())
  .refine((v) => v !== "", "Must not be empty")
  .refine(
    (v) => [...v].every((c) => c.charCodeAt(0) > 0x1f && c !== "\x7f"),
    "Invalid characters",
  )
  .optional();

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const bag = (v: unknown): Record<string, boolean> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([k, x]) => [
          k,
          x === true,
        ]),
      )
    : {};
const addresses = (v: unknown) =>
  Array.isArray(v)
    ? v
        .filter(
          (a): a is Record<string, unknown> => !!a && typeof a === "object",
        )
        .map((a) => ({
          name: typeof a.name === "string" ? a.name : null,
          email: str(a.email),
        }))
    : [];

type Admin = ReturnType<typeof stalwartAs>;

/** The list rows of the given messages, in the order of `ids`. */
async function rowsOf(admin: Admin, accountId: string, ids: string[]) {
  const rows = await getEmails(admin, accountId, ids);
  const byId = new Map(rows.map((e) => [e.id as string, e]));
  return ids.flatMap((id) => {
    const e = byId.get(id);
    if (!e) return [];
    return [
      {
        id,
        threadId: typeof e.threadId === "string" ? e.threadId : null,
        mailboxIds: bag(e.mailboxIds),
        keywords: bag(e.keywords),
        from: addresses(e.from),
        subject: str(e.subject),
        preview: str(e.preview),
        receivedAt: typeof e.receivedAt === "string" ? e.receivedAt : null,
        size: typeof e.size === "number" ? e.size : 0,
        hasAttachment: e.hasAttachment === true,
      },
    ];
  });
}

/** Content types an attachment may keep; anything else is sent as opaque bytes. */
const SAFE_TYPES =
  /^(image\/(png|jpeg|gif|webp)|application\/pdf|text\/plain|message\/rfc822)$/i;

/** A file name safe inside a header: no path, no control, quote or non-ASCII byte in the plain form. */
export function safeFileName(raw: string | undefined): string {
  const base = (raw ?? "").split(/[\\/]/).pop() ?? "";
  const clean = [...base]
    .filter(
      (c) => c.charCodeAt(0) > 0x1f && c.charCodeAt(0) !== 0x7f && c !== '"',
    )
    .join("")
    .trim();
  return clean === "" ? "attachment" : clean.slice(0, 200);
}

/** encodeURIComponent leaves `'()*` bare; RFC 5987 attr-char does not allow them. */
const rfc5987 = (s: string): string =>
  encodeURIComponent(s).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export function attachmentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/[;\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${rfc5987(name)}`;
}

/** List, actions and blob download of one account's messages (guard policy `own-account`). */
export async function messageRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["mail"];

  r.get(
    "/api/mail/accounts/:accountId/messages",
    {
      schema: {
        tags,
        summary:
          "Messages of a folder: sender, subject, text preview, date; paged, sorted, optional full-text search",
        params: z.object({ accountId: accountIdSchema }),
        querystring: z.object({
          mailboxId: idSchema.optional(),
          q: z.string().max(200).optional().describe("Full-text search"),
          position: z.coerce.number().int().min(0).default(0),
          limit: z.coerce
            .number()
            .int()
            .min(1)
            .max(MAX_PAGE)
            .default(DEFAULT_PAGE),
          hasAttachment: flagParam.describe("Only messages with an attachment"),
          unread: flagParam.describe("Only unread messages"),
          starred: flagParam.describe("Only flagged messages"),
          after: instantParam.describe("Received at or after (UTC, Z)"),
          before: instantParam.describe("Received before (UTC, Z)"),
          from: textParam.describe("Sender name or address"),
          subject: textParam.describe("Words of the subject"),
          sort: z.enum(SORT_PROPERTIES).default("receivedAt"),
          order: z.enum(["asc", "desc"]).default("desc"),
        }),
        response: { 200: pageSchema, ...errors },
      },
    },
    async (request) => {
      const { accountId } = request.params;
      const {
        mailboxId,
        q,
        position,
        limit,
        sort,
        order,
        hasAttachment,
        unread,
        starred,
        after,
        before,
        from,
        subject,
      } = request.query;
      const admin = stalwartAs(actorOf(request));
      return viaStalwart(async () => {
        const page = await queryEmails(admin, accountId, {
          mailboxId,
          text: q,
          hasAttachment,
          unread,
          flagged: starred,
          after,
          before,
          from,
          subject,
          position,
          limit,
          sortBy: sort,
          ascending: order === "asc",
        });
        const items = await rowsOf(admin, accountId, page.ids);
        return { total: page.total, position: page.position, items };
      });
    },
  );

  r.get(
    "/api/mail/inboxes/messages",
    {
      // No :accountId in the URL: the answer covers the accounts the caller may open.
      config: { policy: "session-or-oauth" },
      schema: {
        tags,
        summary:
          "Messages of the inboxes of every account the caller may open, merged and newest first; each row names its account",
        querystring: z.object({
          position: z.coerce.number().int().min(0).max(1000).default(0),
          limit: z.coerce
            .number()
            .int()
            .min(1)
            .max(MAX_PAGE)
            .default(DEFAULT_PAGE),
          unread: flagParam.describe("Only unread messages"),
        }),
        response: {
          200: z.object({
            total: z.number(),
            position: z.number(),
            items: z.array(messageSchema.extend({ accountId: z.string() })),
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { position, limit, unread } = request.query;
      const actor = actorOf(request);
      const admin = stalwartAs(actor);
      return viaStalwart(async () => {
        const accounts = await listMailAccounts(db, actor, () => admin);
        // Each account is read down to the end of the requested page, in
        // JMAP-sized chunks, so any position up to the cap is reachable.
        const want = position + limit;
        const settled = await Promise.allSettled(
          accounts.map(async ({ accountId }) => {
            const inbox = (await listMailboxes(admin, accountId)).find(
              (b) => b.role === "inbox",
            );
            if (!inbox) return { total: 0, items: [] };
            const items: Awaited<ReturnType<typeof rowsOf>> = [];
            let total = 0;
            for (let at = 0; at < want; at += MAX_PAGE) {
              const page = await queryEmails(admin, accountId, {
                mailboxId: inbox.id,
                unread,
                position: at,
                limit: Math.min(MAX_PAGE, want - at),
                sortBy: "receivedAt",
                ascending: false,
              });
              total = page.total;
              items.push(...(await rowsOf(admin, accountId, page.ids)));
              if (page.ids.length < Math.min(MAX_PAGE, want - at)) break;
            }
            return {
              total,
              items: items.map((m) => ({ ...m, accountId })),
            };
          }),
        );
        // One failing account must not break the others.
        const perAccount = settled.flatMap((r) =>
          r.status === "fulfilled" ? [r.value] : [],
        );
        const merged = perAccount
          .flatMap((a) => a.items)
          .sort((a, b) =>
            (b.receivedAt ?? "").localeCompare(a.receivedAt ?? ""),
          );
        return {
          total: perAccount.reduce((n, a) => n + a.total, 0),
          position,
          items: merged.slice(position, position + limit),
        };
      });
    },
  );

  r.post(
    "/api/mail/accounts/:accountId/messages/actions",
    {
      schema: {
        tags,
        summary:
          "Act on messages: markRead, markUnread, flag, unflag, move, archive, trash, destroy",
        params: z.object({ accountId: accountIdSchema }),
        body: actionBody,
        response: { 200: actionResult, ...errors },
      },
    },
    async (request) => {
      const { action, mailboxId } = request.body;
      const ids = [...new Set(request.body.ids)];
      if (mailboxId !== undefined && action !== "move") {
        throw new HttpError(400, "A folder is only valid for a move.");
      }
      return viaStalwart(async () => {
        const result = await applyMessageAction(
          stalwartAs(actorOf(request)),
          request.params.accountId,
          action,
          ids,
          mailboxId,
        );
        // Only what Stalwart confirmed (`updated`), and only the two read actions.
        if (action === "markRead" || action === "markUnread") {
          followReadState(
            db,
            request.params.accountId,
            result.updated,
            action === "markUnread",
            { warn: (m) => request.log.warn(m) },
          );
        }
        return result;
      });
    },
  );

  r.get(
    "/api/mail/accounts/:accountId/blobs/:blobId",
    {
      schema: {
        tags,
        summary:
          "Download a blob (attachment or raw message) of the account; always sent as an attachment, never displayed",
        params: z.object({ accountId: accountIdSchema, blobId: idSchema }),
        querystring: z.object({
          name: z.string().max(255).optional().describe("File name to suggest"),
        }),
        response: { ...errors },
      },
    },
    async (request, reply) => {
      const admin = stalwartAs(actorOf(request));
      const { accountId, blobId } = request.params;
      const blob = await viaStalwart(async () => {
        try {
          return await downloadBlob(admin, accountId, blobId);
        } catch (error) {
          // Stalwart answers 403 for a blob of another account: same as unknown.
          if (
            (error instanceof JmapHttpError && error.status === 404) ||
            (error instanceof JmapAuthError && error.status === 403)
          ) {
            throw new HttpError(404, "Not found.");
          }
          throw error;
        }
      });
      const type = blob.contentType.split(";")[0]?.trim() ?? "";
      return reply
        .header(
          "content-type",
          SAFE_TYPES.test(type) ? type : "application/octet-stream",
        )
        .header(
          "content-disposition",
          attachmentDisposition(safeFileName(request.query.name)),
        )
        .header("x-content-type-options", "nosniff")
        .header("cache-control", "private, no-store")
        .send(Buffer.from(blob.bytes) as never);
    },
  );
}
