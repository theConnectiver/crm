// Entry point of the assistant (AI-3): reads the AI-1 settings, obtains a
// token through the OAuth flow with the owner's consent, runs the bounded loop
// and writes the trace to the audit log. See adr/ADR-022-assistant-loop-as-oauth-client.md
import { randomUUID } from "node:crypto";
import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { ASSISTANT_SCOPES, readAssistantKey } from "../settings/assistant.ts";
import type { Http } from "./http.ts";
import { runLoop, type RunTrace } from "./loop.ts";
import { mcpClient } from "./mcp-client.ts";
import { openAiChat, type ChatModel } from "./model.ts";
import {
  assertAssistantScopes,
  connectOAuth,
  type ConsentProvider,
} from "./oauth-client.ts";

export * from "./http.ts";
export { callbackFromHop, type ConsentProvider } from "./oauth-client.ts";
export { runLoop, type RunTrace } from "./loop.ts";

export const AUDIT_ENTITY = "assistant_run";

/** Trace -> audit_log, one row per run. The actor is the assistant, never the owner. */
export function auditJournal(
  db: Db,
  now: () => number = Date.now,
  runId: string = randomUUID(),
) {
  return (trace: RunTrace): void => {
    writeAudit(db, {
      actor: `assistant:${runId}`,
      action: "create",
      entity: AUDIT_ENTITY,
      recordId: now(),
      after: trace,
    });
  };
}

export async function runAssistantTask(deps: {
  db: Db;
  /** Server secret that seals the stored key. */
  secret: string;
  http: Http;
  origin: string;
  consent: ConsentProvider;
  task: string;
  /** Model name sent to the endpoint. */
  modelName?: string;
  /** Test seam: replaces the HTTP model. */
  model?: ChatModel;
  maxSteps?: number;
  maxMs?: number;
  now?: () => number;
}): Promise<RunTrace> {
  const row = deps.db
    .prepare(
      "select endpoint_url, allowed_scopes, enabled from assistant_config where id = 1",
    )
    .get() as {
    endpoint_url: string | null;
    allowed_scopes: string;
    enabled: number;
  };
  if (row.enabled !== 1) throw new Error("the assistant is disabled");
  const scopes = assertAssistantScopes(
    (JSON.parse(row.allowed_scopes) as string[]).filter((s) =>
      (ASSISTANT_SCOPES as readonly string[]).includes(s),
    ),
  );
  let model = deps.model;
  if (!model) {
    const key = readAssistantKey(deps.db, deps.secret);
    if (!row.endpoint_url || key === null) {
      throw new Error("the assistant has no endpoint or key");
    }
    model = openAiChat({
      url: row.endpoint_url,
      model: deps.modelName ?? "assistant",
      apiKey: key,
    });
  }
  const oauth = await connectOAuth({
    http: deps.http,
    origin: deps.origin,
    scopes,
    consent: deps.consent,
    onRegistered: (clientId) =>
      deps.db
        .prepare(
          "update oauth_clients set is_assistant = 1 where client_id = ?",
        )
        .run(clientId),
    now: deps.now,
  });
  const mcp = mcpClient(deps.http, () => oauth.tokens.accessToken);
  try {
    return await runLoop({
      model,
      mcp,
      task: deps.task,
      maxSteps: deps.maxSteps,
      maxMs: deps.maxMs,
      now: deps.now,
      journal: auditJournal(deps.db, deps.now),
    });
  } finally {
    await oauth.revoke().catch(() => undefined);
  }
}
