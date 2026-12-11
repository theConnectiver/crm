// A plain MCP client over /mcp (Streamable HTTP, stateless, JSON answers).
// Nothing here knows about the CRM beyond the protocol: the tool list and the
// refusals are whatever the server gives any client holding the same token.
import type { Http } from "./http.ts";

export interface McpTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface McpResult {
  isError: boolean;
  text: string;
  /** Set when the server held the action for a human (approval queue). */
  pendingActionId?: number;
}

export interface McpClient {
  listTools(): Promise<McpTool[]>;
  callTool(
    name: string,
    args: Record<string, unknown>,
    opts?: { signal?: AbortSignal },
  ): Promise<McpResult>;
}

export function mcpClient(http: Http, token: () => string): McpClient {
  let id = 0;
  const rpc = async (
    method: string,
    params: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    const res = await http({
      method: "POST",
      path: "/mcp",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${token()}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      signal,
    });
    if (res.status !== 200)
      throw new Error(`mcp ${method} answered ${res.status}`);
    const j = JSON.parse(res.body) as {
      result?: unknown;
      error?: { message: string };
    };
    if (j.error) throw new Error(`mcp ${method}: ${j.error.message}`);
    return j.result;
  };
  return {
    async listTools() {
      const r = (await rpc("tools/list", {})) as { tools: McpTool[] };
      return r.tools;
    },
    async callTool(name, args, opts) {
      const r = (await rpc(
        "tools/call",
        { name, arguments: args },
        opts?.signal,
      )) as {
        isError?: boolean;
        content?: { type: string; text?: string }[];
        structuredContent?: { pendingActionId?: unknown };
      };
      const text = (r.content ?? []).map((c) => c.text ?? "").join("\n");
      const pending = r.structuredContent?.pendingActionId;
      return {
        isError: r.isError === true,
        text,
        ...(typeof pending === "number" ? { pendingActionId: pending } : {}),
      };
    },
  };
}
