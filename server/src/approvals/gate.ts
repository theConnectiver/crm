import { createHash, randomBytes } from "node:crypto";
import type {
  FastifyInstance,
  FastifyRequest,
  LightMyRequestResponse,
} from "fastify";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import { HttpError } from "../errors.ts";
import type { Db } from "../db/open.ts";
import { DRY_RUN_HEADER, DRY_RUN_ROUTES } from "../records/dryRun.ts";
import { getRecord } from "../records/service.ts";
import type { OAuthScope } from "../oauth/scopes.ts";
import { REDACTED, redactText } from "./redact.ts";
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
// Starts with the OAuth access prefix so the guard routes it to the OAuth branch.
export const OAUTH_REPLAY_PREFIX = "oat_replay_";
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
// A request still `running` after this long is taken as crashed (the process died
// before it could store a response), so its key can be reused. Two minutes is well
// above a normal API call (the slowest, a mail send, is bounded by a 30 s JMAP
// timeout) and far below the 24 h TTL that used to block a retry with 409.
export const IDEMPOTENCY_RUNNING_TIMEOUT_MS = 2 * 60 * 1000;
const MUTATING = new Set(["POST", "PATCH", "PUT", "DELETE"]);
const KEY_PATTERN = /^[\x21-\x7e]{1,200}$/;

/** Runs an approved internal action (see `Gate.hold`); its status and body are the outcome. */
export type InternalHandler = (ctx: {
  actionId: number;
  body: unknown;
  admin: StalwartAdminClient;
  approvedBy: string;
}) => Promise<{ status: number; body: string }>;

export type Gate = {
  store: ApprovalStore;
  /** Handlers of internal actions, keyed by the `url` they are held under. */
  internal: Map<string, InternalHandler>;
  /**
   * Hold an action the server itself wants to run for a session user (a session
   * request is never held by the HTTP gate). It runs only after that user
   * approves, through the handler registered under `key`.
   */
  hold: (action: {
    userId: number;
    key: string;
    body: unknown;
    summary: string;
    risk: "high" | "medium";
  }) => { id: number } | null;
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

type Notify = (
  userId: number,
  summary: string,
  actionId: number,
  /** True for an action the CRM itself holds (an invitation), false for a Bearer caller's. */
  internal?: boolean,
) => void;

/** True when the request is authenticated by a Bearer credential, not a session or a feed URL. */
export function isBearerRequest(request: FastifyRequest): boolean {
  const principal = request.principal;
  if (request.headers.authorization === undefined || !principal) return false;
  if (principal.kind === "session") return principal.oauth !== undefined;
  return principal.kind !== "feed" && principal.kind !== "booking";
}

/** Stable name of the caller: `token:<id>` for a key, `oauth:<grantId>` for an OAuth grant. */
export const requesterOf = (principal: {
  kind: string;
  id?: unknown;
  oauth?: { grantId: number };
}): string =>
  principal.oauth
    ? `oauth:${principal.oauth.grantId}`
    : `${principal.kind}:${String(principal.id ?? "")}`;

/** What to store to replay this request later (a key, or an OAuth grant). */
function storedPrincipalOf(request: FastifyRequest): StoredPrincipal {
  const p = request.principal!;
  if (p.kind === "session" && p.oauth) {
    return {
      kind: "oauth",
      grantId: p.oauth.grantId,
      clientId: p.oauth.clientId,
      userId: p.oauth.userId,
      scopes: [...p.oauth.scopes],
    };
  }
  if (p.kind !== "token") throw new HttpError(403, "Not replayable.");
  return { kind: "token", id: p.id, scope: p.scope, domains: p.domains };
}

/** The grant behind a stored OAuth principal, unless it was revoked or its user disabled. */
function liveGrant(db: Db, grantId: number) {
  return db
    .prepare(
      `select g.id as grant_id, g.client_id, u.id as user_id, u.email,
              u.stalwart_account_id as account_id, u.role
         from oauth_grants g join users u on u.id = g.user_id
        where g.id = ? and g.revoked_at is null and u.disabled_at is null`,
    )
    .get(grantId) as
    | {
        grant_id: number;
        client_id: string;
        user_id: number;
        email: string;
        account_id: string;
        role: "super-admin" | "user";
      }
    | undefined;
}

/** True while the API key exists and is not revoked. */
const liveKey = (db: Db, id: number): boolean =>
  db
    .prepare("select 1 from api_tokens where id = ? and revoked_at is null")
    .get(id) !== undefined;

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
  deps: {
    db: Db;
    now: () => number;
    notify?: Notify;
    /** An approval row of this user was created, decided or expired. */
    onChange?: (userId: number | null) => void;
    limits?: { ttlMs: number; maxPending: number };
  },
): Gate {
  const { db, now } = deps;
  const store = createApprovalStore(db, now, deps.limits, deps.onChange);
  const replays = new Map<string, StoredPrincipal>();

  // A replayed request authenticates with a one-shot credential that only this
  // process can mint: it resolves to the original requester, so the route runs
  // with that identity and every check of the guard applies again.
  const verify = app.tokens.verify.bind(app.tokens);
  app.tokens.verify = (secret: string) => {
    const principal = replays.get(secret);
    if (principal === undefined) return verify(secret);
    // Like an OAuth grant, the key must still be valid when the human approves.
    if (principal.kind !== "token" || !liveKey(db, principal.id)) {
      return undefined;
    }
    return {
      id: principal.id,
      scope: principal.scope as "read" | "write",
      domains: principal.domains,
    };
  };
  // An OAuth replay does not need the 15-minute access token to be alive: the
  // grant is what counts. A revoked grant (or a disabled user) refuses it.
  const verifyAccess = app.oauth.verifyAccess.bind(app.oauth);
  app.oauth.verifyAccess = (secret: string) => {
    const principal = replays.get(secret);
    if (!principal) return verifyAccess(secret);
    if (principal.kind !== "oauth") return undefined;
    const grant = liveGrant(db, principal.grantId);
    if (!grant) return undefined;
    return {
      tokenId: 0,
      grantId: grant.grant_id,
      clientId: grant.client_id,
      userId: grant.user_id,
      email: grant.email,
      accountId: grant.account_id,
      role: grant.role,
      scopes: principal.scopes as OAuthScope[],
      resource: null,
    };
  };

  const gate: Gate = {
    store,
    internal: new Map(),
    hold(action) {
      const requester = `user:${action.userId}`;
      if (store.atCap(requester)) return null;
      const held = store.create({
        requester,
        principal: { kind: "internal", userId: action.userId },
        userId: action.userId,
        method: "POST",
        url: action.key,
        body: action.body,
        summary: action.summary,
        preview: undefined,
        risk: action.risk,
      });
      deps.notify?.(action.userId, action.summary, held.id, true);
      return { id: held.id };
    },
    async replay(principal, request) {
      if (principal.kind === "internal") {
        throw new HttpError(500, "An internal action has no HTTP replay.");
      }
      const secret =
        (principal.kind === "oauth" ? OAUTH_REPLAY_PREFIX : REPLAY_PREFIX) +
        randomBytes(24).toString("base64url");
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
    // A dry run on a route that honors it (the generic records writes)
    // commits nothing: never hold it for approval, never store it.
    if (
      request.headers[DRY_RUN_HEADER] === "1" &&
      DRY_RUN_ROUTES.test(request.routeOptions.url ?? "")
    ) {
      return;
    }
    const secret = /^Bearer (\S+)$/i.exec(
      request.headers.authorization ?? "",
    )?.[1];
    if (secret && replays.has(secret)) return; // an approved replay: neither held nor stored

    const principal = storedPrincipalOf(request);
    const requester = requesterOf(request.principal!);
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
      db.prepare(
        "delete from idempotency_keys where response_status is null and created_at < ?",
      ).run(now() - IDEMPOTENCY_RUNNING_TIMEOUT_MS);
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
        // A response that carried a secret was cached redacted: the secret is not
        // given out twice, and the header says so.
        if (seen.response_body?.includes(REDACTED)) {
          void reply.header("idempotent-secret-redacted", "true");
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
    if (store.atCap(requester)) {
      throw new HttpError(
        429,
        `Trop d'actions en attente de validation (${store.maxPending} au maximum pour cette connexion). Validez ou refusez les demandes en cours avant d'en envoyer d'autres.`,
      );
    }
    const params = (request.params ?? {}) as Record<string, string>;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const summary = rule.summary({ params, body });
    const userId = principal.kind === "oauth" ? principal.userId : ownerOf(db);
    const action = store.create({
      requester,
      principal,
      userId,
      method: request.method,
      url: request.url,
      body: request.body,
      summary,
      risk: rule.risk,
      preview: previewOf(db, request.method, params, request.body),
    });
    if (userId !== null) deps.notify?.(userId, summary, action.id);
    return reply.code(202).send({
      pendingActionId: action.id,
      status: "pending",
      message:
        "Action en attente de validation par l'utilisateur: NOT executed yet, do not retry. Poll GET /api/approvals/" +
        action.id +
        " (approvals_get) for the outcome.",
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
      redactText(payload).text,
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
