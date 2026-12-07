import type { FastifyInstance } from "fastify";
import { makeBareApp } from "./helpers.ts";

/** The real app plus a JSON-RPC caller of /mcp that sends the given Bearer token. */
export async function makeMcpApp(role: "write" | "read" = "write") {
  const { app, db, config } = await makeBareApp(
    {},
    { requestsPerMinute: 100_000, authFailuresPerMinute: 100_000 },
  );
  await app.ready();
  const { token } = app.tokens.create("mcp-test", role);
  let id = 0;
  async function rpc(
    method: string,
    params: unknown = {},
    bearer: string | null = token,
  ) {
    const res = await (app as FastifyInstance).inject({
      method: "POST",
      url: "/mcp",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      payload: { jsonrpc: "2.0", id: ++id, method, params },
    });
    return { res, body: res.body ? safeJson(res.body) : null };
  }
  const call = async (name: string, args: unknown = {}, bearer = token) => {
    const { body } = await rpc("tools/call", { name, arguments: args }, bearer);
    return (body as { result: any }).result;
  };
  return { app, db, config, token, rpc, call };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
