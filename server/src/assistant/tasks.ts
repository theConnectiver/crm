// Assistant tasks (AI-4): the owner queues a task with a signed-in session;
// the assistant runs it through the AI-3 loop, one task at a time per user.
// The consent step reuses the queuing session's headers, kept in memory only,
// so a task that has not finished when the server stops is marked failed
// explicitly at the next start. No mail scope exists, so no mail reaches the model.
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import { publicOrigin } from "../oauth/routes.ts";
import {
  assertAssistantEnabled,
  isAssistantEnabled,
} from "../settings/assistant.ts";
import { injectHttp } from "./http.ts";
import { runAssistantTask } from "./index.ts";
import type { ChatModel } from "./model.ts";
import { callbackFromHop, type ConsentProvider } from "./oauth-client.ts";
import { ASSISTANT_SCOPES } from "../settings/assistant.ts";

export const TASK_MAX_CHARS = 4000;
export const TASK_MAX_OPEN_PER_USER = 5;
const RESTART_ERROR = "Interrupted by a server restart.";
const FORM = { "content-type": "application/x-www-form-urlencoded" };

/** Tasks left open by a stopped server cannot resume (the consent needs a live session): fail them. */
export function failInterruptedTasks(db: Db, now: () => number): number {
  return db
    .prepare(
      `update assistant_tasks set status = 'failed', error = ?, finished_at = ?
       where status in ('queued', 'running')`,
    )
    .run(RESTART_ERROR, now()).changes;
}

type Row = {
  id: number;
  user_id: number;
  task: string;
  status: "queued" | "running" | "done" | "failed";
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
  answer: string | null;
  error: string | null;
  trace_json: string | null;
};

const taskOut = z.object({
  id: z.number().int(),
  task: z.string(),
  status: z.enum(["queued", "running", "done", "failed"]),
  createdAt: z.number().int(),
  startedAt: z.number().int().nullable(),
  finishedAt: z.number().int().nullable(),
  answer: z.string().nullable(),
  error: z.string().nullable(),
  trace: z
    .unknown()
    .describe(
      "Steps of the run (tool names, redacted arguments, short excerpts)",
    ),
  heldActions: z
    .array(z.number().int())
    .describe("Ids of the held actions this task produced"),
});

const toOut = (db: Db, r: Row): z.infer<typeof taskOut> => ({
  id: r.id,
  task: r.task,
  status: r.status,
  createdAt: r.created_at,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  answer: r.answer,
  error: r.error,
  trace: r.trace_json === null ? null : JSON.parse(r.trace_json),
  heldActions: (
    db
      .prepare(
        "select id from pending_actions where assistant_task_id = ? order by id",
      )
      .all(r.id) as { id: number }[]
  ).map((a) => a.id),
});

export async function assistantTaskRoutes(
  app: FastifyInstance,
  deps: {
    db: Db;
    config: Config;
    now?: () => number;
    /** Test seam: replaces the HTTP model. */
    model?: ChatModel;
    maxSteps?: number;
    maxMs?: number;
  },
): Promise<void> {
  const { db, config, now = Date.now } = deps;
  applyPolicy(app, "session");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["assistant"];
  const errors = {
    400: errorBodySchema,
    401: errorBodySchema,
    403: errorBodySchema,
    404: errorBodySchema,
  };
  failInterruptedTasks(db, now);
  /** Per user: the tail of the chain, so tasks of one user never overlap. */
  const chains = new Map<number, Promise<void>>();
  const active = new Set<Promise<void>>();

  const userOf = (request: FastifyRequest): number => {
    const p = request.principal;
    if (p?.kind !== "session") throw new HttpError(403, "Session required.");
    const u = db
      .prepare("select id from users where email = ?")
      .get(p.email) as { id: number } | undefined;
    if (!u) throw new HttpError(403, "Unknown user.");
    return u.id;
  };

  const consentFor =
    (headers: Record<string, string>): ConsentProvider =>
    async (authorizeUrl) => {
      const query = authorizeUrl.split("?")[1] ?? "";
      const res = await app.inject({
        method: "POST",
        url: "/oauth/consent",
        headers: { ...headers, ...FORM },
        payload:
          query +
          "&decision=allow&" +
          new URLSearchParams(
            ASSISTANT_SCOPES.map((s) => ["grant", s]),
          ).toString(),
      });
      if (res.statusCode !== 200) throw new Error("the owner's consent failed");
      return callbackFromHop(res.body);
    };

  const execute = async (
    row: Row,
    headers: Record<string, string>,
    origin: string,
  ): Promise<void> => {
    db.prepare(
      "update assistant_tasks set status = 'running', started_at = ? where id = ?",
    ).run(now(), row.id);
    let status: "done" | "failed" = "failed";
    let answer: string | null = null;
    let error: string | null = null;
    let trace: unknown = null;
    let held: number[] = [];
    try {
      assertAssistantEnabled(db);
      const t = await runAssistantTask({
        db,
        secret: config.sessionSecret,
        http: injectHttp(app),
        origin,
        consent: consentFor(headers),
        task: row.task,
        model: deps.model,
        maxSteps: deps.maxSteps,
        maxMs: deps.maxMs,
        now,
      });
      trace = t;
      held = t.held;
      answer = t.answer;
      status = t.status === "done" ? "done" : "failed";
      error = t.status === "done" ? null : (t.error ?? `Stopped: ${t.status}.`);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    if (status === "failed")
      app.log.warn({ task: row.id, error }, "assistant task failed");
    db.transaction(() => {
      db.prepare(
        `update assistant_tasks set status = ?, finished_at = ?, answer = ?, error = ?, trace_json = ?
         where id = ?`,
      ).run(
        status,
        now(),
        answer,
        error,
        trace === null ? null : JSON.stringify(trace),
        row.id,
      );
      for (const id of held) {
        db.prepare(
          "update pending_actions set assistant_task_id = ? where id = ? and user_id = ?",
        ).run(row.id, id, row.user_id);
      }
    })();
  };

  const enqueue = (
    row: Row,
    headers: Record<string, string>,
    origin: string,
  ): void => {
    const prev = chains.get(row.user_id) ?? Promise.resolve();
    const next: Promise<void> = prev
      .then(() => execute(row, headers, origin))
      .catch((e: unknown) => {
        app.log.error({ err: e, task: row.id }, "assistant task crashed");
      })
      .finally(() => {
        active.delete(next);
        if (chains.get(row.user_id) === next) chains.delete(row.user_id);
      });
    chains.set(row.user_id, next);
    active.add(next);
  };
  app.addHook("onClose", async () => {
    await Promise.allSettled([...active]);
  });

  r.post(
    "/api/assistant/tasks",
    {
      schema: {
        tags,
        summary:
          "Queue an assistant task (the assistant runs it, held actions wait for approval)",
        body: z
          .object({ task: z.string().trim().min(1).max(TASK_MAX_CHARS) })
          .strict(),
        response: { 201: taskOut, 409: errorBodySchema, ...errors },
      },
    },
    async (request, reply) => {
      const userId = userOf(request);
      assertAssistantEnabled(db);
      const open = db
        .prepare(
          "select count(*) as n from assistant_tasks where user_id = ? and status in ('queued','running')",
        )
        .get(userId) as { n: number };
      if (open.n >= TASK_MAX_OPEN_PER_USER) {
        throw new HttpError(409, "Too many assistant tasks are waiting.");
      }
      const row = db
        .prepare(
          "insert into assistant_tasks (user_id, task, created_at) values (?, ?, ?) returning *",
        )
        .get(userId, request.body.task, now()) as Row;
      const h = request.headers;
      const headers: Record<string, string> = {};
      for (const k of ["cookie", "origin", "sec-fetch-site", "host"] as const) {
        const v = h[k];
        if (typeof v === "string") headers[k] = v;
      }
      enqueue(row, headers, publicOrigin(config, request));
      return reply.code(201).send(toOut(db, row));
    },
  );

  r.get(
    "/api/assistant/tasks",
    {
      schema: {
        tags,
        summary:
          "Whether the assistant is switched on, and your assistant tasks, newest first",
        response: {
          200: z.object({
            enabled: z
              .boolean()
              .describe("False while an administrator has the assistant off"),
            tasks: z.array(taskOut),
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const rows = db
        .prepare(
          "select * from assistant_tasks where user_id = ? order by id desc limit 50",
        )
        .all(userOf(request)) as Row[];
      return {
        enabled: isAssistantEnabled(db),
        tasks: rows.map((x) => toOut(db, x)),
      };
    },
  );

  r.get(
    "/api/assistant/tasks/:id",
    {
      schema: {
        tags,
        summary: "One assistant task with its trace and held actions",
        params: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: taskOut, ...errors },
      },
    },
    async (request) => {
      const row = db
        .prepare("select * from assistant_tasks where id = ? and user_id = ?")
        .get(request.params.id, userOf(request)) as Row | undefined;
      if (!row) throw new HttpError(404, "Task not found.");
      return toOut(db, row);
    },
  );
}
