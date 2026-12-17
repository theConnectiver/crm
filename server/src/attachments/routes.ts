import { createReadStream } from "node:fs";
import { applyPolicy } from "../auth/policy.ts";
import { Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { HttpError, errorBodySchema } from "../errors.ts";
import { pathOf, safeMime, sanitizeName, storeStream } from "./files.ts";
import {
  canReadAttachment,
  findAttachment,
  releaseUnreferenced,
} from "./service.ts";

export type AttachmentsOptions = {
  db: Db;
  dir: string;
  maxBytes: number;
  actorOf?: (request: FastifyRequest) => string | null;
};

const fileId = z.string().regex(/^[0-9a-f]{32}$/, "Invalid attachment id");
const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  413: errorBodySchema,
  415: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
};
const meta = z.object({
  id: fileId,
  name: z.string(),
  mime: z.string(),
  size: z.number().int(),
  src: z.string().describe("Relative URL that serves the file"),
});

const metaOf = (row: {
  file_id: string;
  name: string;
  mime: string;
  size: number;
}) => ({
  id: row.file_id,
  name: row.name,
  mime: row.mime,
  size: row.size,
  src: `/api/attachments/${row.file_id}`,
});

/** `attachment; filename="ascii"; filename*=UTF-8''encoded`, safe for any name. */
const disposition = (name: string): string => {
  const ascii = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
};

/**
 * Register inside the authenticated scope: the guard makes upload and delete
 * need a write token or a session, and download a read token or better.
 * The upload body is the raw file, not multipart: no parser, no dependency.
 */
export async function attachmentsRoutes(
  app: FastifyInstance,
  { db, dir, maxBytes, actorOf = () => null }: AttachmentsOptions,
): Promise<void> {
  // Only this plugin's routes see the raw-stream parser: every content type
  // (JSON included) reaches the handler as an unread stream.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", (_request, payload, done) =>
    done(null, payload),
  );
  applyPolicy(app, "session-or-token");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["attachments"];

  r.post(
    "/api/attachments",
    {
      // Fastify refuses a larger declared Content-Length with 413 before any read.
      bodyLimit: maxBytes,
      schema: {
        tags,
        summary: "Upload a file",
        description: `The request body is the raw file (any content type), at most ${maxBytes} bytes. The original name goes in the \`name\` query parameter; it is sanitized and kept as metadata only. The file is stored under a random identifier.`,
        querystring: z.object({ name: z.string().max(1000).optional() }),
        body: z.unknown(),
        response: { 201: meta, ...errors },
      },
    },
    async (request, reply) => {
      const body: unknown = request.body;
      if (!(body instanceof Readable)) {
        throw new HttpError(400, "A file body is required");
      }
      const declared = Number(request.headers["content-length"]);
      if (declared > maxBytes) {
        throw new HttpError(413, `File larger than ${maxBytes} bytes`);
      }
      let stored;
      try {
        stored = await storeStream(dir, body, maxBytes);
      } catch (error) {
        if (error instanceof HttpError)
          void reply.header("connection", "close");
        throw error;
      }
      const name = sanitizeName(request.query.name ?? "");
      const mime = safeMime(request.headers["content-type"]);
      const actor = actorOf(request);
      const row = db.transaction(() => {
        const info = db
          .prepare(
            "insert into attachments (file_id, name, mime, size, created_by) values (?, ?, ?, ?, ?)",
          )
          .run(stored.fileId, name, mime, stored.size, actor);
        const created = db
          .prepare("select * from attachments where id = ?")
          .get(info.lastInsertRowid) as Parameters<typeof metaOf>[0] & {
          id: number;
        };
        writeAudit(db, {
          actor,
          action: "create",
          entity: "attachments",
          recordId: created.id,
          after: created,
        });
        return created;
      })();
      return reply.status(201).send(metaOf(row));
    },
  );

  r.get(
    "/api/attachments/:id",
    {
      schema: {
        tags,
        summary: "Download a file",
        description:
          "Always served as an attachment with X-Content-Type-Options: nosniff; HTML, SVG and script types are served as application/octet-stream.",
        params: z.object({ id: fileId }),
        response: { 200: z.unknown(), ...errors },
      },
    },
    async (request, reply) => {
      const row = findAttachment(db, request.params.id);
      // Same 404 for unknown, orphan and out-of-scope files: no existence leak.
      if (!row || !canReadAttachment(db, request.access, row.file_id)) {
        throw new HttpError(404, "Attachment not found");
      }
      const stream = createReadStream(pathOf(dir, row.file_id));
      // A row whose file is gone is a 404, not a crash.
      await new Promise<void>((resolve, reject) => {
        stream.once("open", () => resolve());
        stream.once("error", () =>
          reject(new HttpError(404, "Attachment not found")),
        );
      });
      return reply
        .header("content-type", row.mime)
        .header("content-length", String(row.size))
        .header("content-disposition", disposition(row.name))
        .header("x-content-type-options", "nosniff")
        .send(stream);
    },
  );

  r.delete(
    "/api/attachments/:id",
    {
      schema: {
        tags,
        summary: "Delete a file nothing references",
        description:
          "A file a note, company logo or avatar still mentions is kept (`deleted: false`), so a file shared by two notes survives removing it from one. Files are also released automatically when an update or delete leaves them unreferenced.",
        params: z.object({ id: fileId }),
        response: { 200: z.object({ deleted: z.boolean() }), ...errors },
      },
    },
    async (request) => {
      if (!findAttachment(db, request.params.id)) {
        throw new HttpError(404, "Attachment not found");
      }
      const deleted = await releaseUnreferenced(
        db,
        dir,
        [request.params.id],
        actorOf(request),
      );
      return { deleted: deleted.length > 0 };
    },
  );
}
