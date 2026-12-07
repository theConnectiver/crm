import { createHash, randomBytes } from "node:crypto";
import type {
  FastifyInstance,
  FastifyRequest,
  LightMyRequestResponse,
} from "fastify";
import { HttpError } from "../errors.ts";
import type { Db } from "../db/open.ts";
import { getRecord } from "../records/service.ts";
import { findSensitive } from "./sensitive.ts";
import {
  createApprovalStore,
  type ApprovalStore,
  type StoredPrincipal,
} from "./store.ts";

// The approval gate (see adr/ADR-021-approval-queue-idempotency-undo.md).
// A preHandler on every route: a request authenticated by a Bearer credential
// (an API key today, an OAuth token later) is held when it matches the
// sensitive table, and a Bearer write carrying `Idempotency-Key` is replayed
// from storage. A session request is never touched.

export const REPLAY_PREFIX = "crm_replay_";
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const MUTATING = new Set(["POST", "PATCH", "PUT", "DELETE"]);
const KEY_PATTERN = /^[\x21-\x7e]{1,200}$/;

export type Gate = {
  store: ApprovalStore;
  /** Run a stored action once as its original requester; the result is the HTTP answer. */
  replay: (
    principal: StoredPrincipal,
    request: { method: string; url: string; body: string | null },
  ) => Promise<{
    status: number;
    body: string;
    response: LightMyRequestResponse;
  }>;
};

type Notify = (userId: number, summary: string, actionId: number) => void;

/** True when the request is authenticated by a Bearer credential, not a session or a feed URL. */
export function isBearerRequest(request: FastifyRequest): boolean {
  const kind = request.principal?.kind;
  return (
    request.headers.authorization !== undefined &&
    kind !== undefined &&
    kind !== "session" &&
    kind !== "feed"
  );
}

export const requesterOf = (principal: {
  kind: string;
  id?: unknown;
}): string => `${principal.kind}:${String(principal.id ?? "")}`;

/** The CRM user an API key acts for: the super-admin (a key has no user of its own). */
function ownerOf(db: Db): number | null {
  const row = db
    .prepare(
      "select id from users where role = 'super-admin' order by id limit 1",
    )
    .get() as { id: number } | undefined;
  return row?.id ?? null;
}

function previewOf(
  db: Db,
  method: string,
  params: Record<string, string>,
  body: unknown,
): unknown {
  const snapshot = (entity: string, id: unknown) => {
    try {
      return {
        entity,
        id: Number(id),
        record: getRecord(db, entity, Number(id)),
      };
    } catch {
      return { entity, id: Number(id), record: null };
    }
  };
  if (method === "DELETE" && params["entity"] && params["id"]) {
    return { records: [snapshot(params["entity"], params["id"])] };
  }
  if (typeof body === "object" && body !== null && "loser_id" in body) {
    const merge = body as { loser_id: unknown; winner_id: unknown };
    return {
      records: [
        snapshot("contacts", merge.loser_id),
        snapshot("contacts", merge.winner_id),
      ],
    };
  }
  return undefined;
}

export function registerApprovalGate(
  app: FastifyInstance,
  deps: { db: Db; now: () => number; notify?: Notify },
): Gate {
  const { db, now } = deps;
  const store = createApprovalStore(db, now);
  const replays = new Map<string, StoredPrincipal>();

  // A replayed request authenticates with a one-shot credential that only this
  // process can mint: it resolves to the original requester, so the route runs
  // with that identity and every check of the guard applies again.
  const verify = app.tokens.verify.bind(app.tokens);
  app.tokens.verify = (secret: string) => {
    const principal = replays.get(secret);
    return principal
      ? {
          id: principal.id,
          scope: principal.scope as "read" | "write",
          domains: principal.domains,
        }
      : verify(secret);
  };

  const gate: Gate = {
    store,
    async replay(principal, request) {
      const secret = REPLAY_PREFIX + randomBytes(24).toString("base64url");
      replays.set(secret, principal);
      try {
        const res = await app.inject({
          method: request.method as "POST",
          url: request.url,
          headers: {
            authorization: `Bearer ${secret}`,
            ...(request.body === null
              ? {}
              : { "content-type": "application/json" }),
          },
          ...(request.body === null ? {} : { payload: request.body }),
        });
        return { status: res.statusCode, body: res.body, response: res };
      } finally {
        replays.delete(secret);
      }
    },
  };

  const idem = new WeakMap<object, { requester: string; key: string }>();

  app.addHook("preHandler", async (request, reply) => {
    if (!isBearerRequest(request) || !MUTATING.has(request.method)) return;
    const secret = /^Bearer (\S+)$/i.exec(
      request.headers.authorization ?? "",
    )?.[1];
    if (secret && replays.has(secret)) return; // an approved replay: neither held nor stored

    const principal = request.principal as unknown as StoredPrincipal & {
      kind: string;
    };
    const requester = requesterOf(principal);
    const route = request.routeOptions.url ?? "";

    const header = request.headers["idempotency-key"];
    if (header !== undefined) {
      const key = Array.isArray(header) ? header[0]! : header;
      if (!KEY_PATTERN.test(key)) {
        throw new HttpError(
          400,
          "Idempotency-Key must be 1 to 200 printable characters.",
        );
      }
      const hash = createHash("sha256")
        .update(
          `${request.method}\n${request.url}\n${JSON.stringify(request.body ?? null)}`,
        )
        .digest("hex");
      db.prepare("delete from idempotency_keys where created_at < ?").run(
        now() - IDEMPOTENCY_TTL_MS,
      );
      const seen = db
        .prepare(
          "select request_hash, response_status, response_type, response_body from idempotency_keys where requester = ? and idem_key = ?",
        )
        .get(requester, key) as
        | {
            request_hash: string;
            response_status: number | null;
            response_type: string | null;
            response_body: string | null;
          }
        | undefined;
      if (seen) {
        if (seen.request_hash !== hash) {
          throw new HttpError(
            422,
            "This Idempotency-Key was already used for a different request.",
          );
        }
        if (seen.response_status === null) {
          throw new HttpError(
            409,
            "A request with this Idempotency-Key is still running.",
          );
        }
        return reply
          .code(seen.response_status)
          .header(
            "content-type",
            seen.response_type ?? "application/json; charset=utf-8",
          )
          .header("idempotent-replayed", "true")
          .send(seen.response_body ?? "");
      }
      db.prepare(
        "insert into idempotency_keys (requester, idem_key, request_hash, created_at) values (?, ?, ?, ?)",
      ).run(requester, key, hash, now());
      idem.set(request, { requester, key });
    }

    const rule = findSensitive(request.method, route, request.body);
    if (!rule) return;
    const params = (request.params ?? {}) as Record<string, string>;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const summary = rule.summary({ params, body });
    const userId = ownerOf(db);
    const action = store.create({
      requester,
      principal: {
        kind: principal.kind,
        id: principal.id,
        scope: principal.scope,
        domains: principal.domains,
      },
      userId,
      method: request.method,
      url: request.url,
      body: request.body,
      summary,
      preview: previewOf(db, request.method, params, request.body),
    });
    if (userId !== null) deps.notify?.(userId, summary, action.id);
    return reply.code(202).send({
      pendingActionId: action.id,
      status: "pending",
      message:
        "Action en attente de validation par l'utilisateur. Interrogez GET /api/approvals/" +
        action.id +
        " pour connaître l'issue.",
    });
  });

  app.addHook("onSend", async (request, reply, payload) => {
    const mark = idem.get(request);
    if (!mark) return payload;
    idem.delete(request);
    if (reply.statusCode >= 500 || typeof payload !== "string") {
      db.prepare(
        "delete from idempotency_keys where requester = ? and idem_key = ?",
      ).run(mark.requester, mark.key);
      return payload;
    }
    db.prepare(
      `update idempotency_keys set response_status = ?, response_type = ?, response_body = ?
       where requester = ? and idem_key = ?`,
    ).run(
      reply.statusCode,
      String(
        reply.getHeader("content-type") ?? "application/json; charset=utf-8",
      ),
      payload,
      mark.requester,
      mark.key,
    );
    return payload;
  });

  app.decorate("approvals", gate);
  return gate;
}

declare module "fastify" {
  interface FastifyInstance {
    /** The approval queue and its replay (approvals/gate.ts). */
    approvals: Gate;
  }
}
