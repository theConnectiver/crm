// OpenAI-compatible chat completions with tools. The endpoint and key come
// from the AI-1 settings; the loop never sees how they are stored.
import type { McpTool } from "./mcp-client.ts";

export interface ToolCallRequest {
  id: string;
  name: string;
  /** Raw JSON text as the model wrote it. */
  arguments: string;
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; toolCalls?: ToolCallRequest[] }
  | { role: "tool"; toolCallId: string; content: string };

export interface ChatModel {
  chat(input: {
    messages: readonly ChatMessage[];
    tools: readonly McpTool[];
    signal?: AbortSignal;
  }): Promise<{ content: string | null; toolCalls: ToolCallRequest[] }>;
}

/** Stored on a task when the model address cannot be reached; the panel maps it to French. */
export const UNREACHABLE = "The model could not be reached.";

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export function openAiChat(opts: {
  url: string;
  model: string;
  apiKey?: string;
  fetch?: Fetch;
}): ChatModel {
  const doFetch: Fetch = opts.fetch ?? ((u, i) => fetch(u, i));
  return {
    async chat({ messages, tools, signal }) {
      /** A transport failure (refused, DNS, reset, timeout) gets one stable message. */
      const send = async (init: RequestInit): Promise<Response> => {
        try {
          return await doFetch(opts.url, init);
        } catch (e) {
          if (signal?.aborted) throw e;
          throw new Error(UNREACHABLE, { cause: e });
        }
      };
      const res = await send({
        method: "POST",
        signal,
        redirect: "manual",
        headers: {
          "content-type": "application/json",
          ...(opts.apiKey ? { authorization: `Bearer ${opts.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: opts.model,
          temperature: 0,
          messages: messages.map((m) =>
            m.role === "assistant"
              ? {
                  role: "assistant",
                  content: m.content,
                  ...(m.toolCalls?.length
                    ? {
                        tool_calls: m.toolCalls.map((c) => ({
                          id: c.id,
                          type: "function",
                          function: { name: c.name, arguments: c.arguments },
                        })),
                      }
                    : {}),
                }
              : m.role === "tool"
                ? {
                    role: "tool",
                    tool_call_id: m.toolCallId,
                    content: m.content,
                  }
                : m,
          ),
          tools: tools.map((t) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description ?? "",
              parameters: t.inputSchema,
            },
          })),
        }),
      });
      if (!res.ok) throw new Error(`model endpoint answered ${res.status}`);
      const data = (await res.json()) as {
        choices?: {
          message?: {
            content?: string | null;
            tool_calls?: {
              id?: string;
              function?: { name?: string; arguments?: string };
            }[];
          };
        }[];
      };
      const msg = data.choices?.[0]?.message;
      return {
        content: msg?.content ?? null,
        toolCalls: (msg?.tool_calls ?? []).flatMap((c, i) =>
          c.function?.name
            ? [
                {
                  id: c.id ?? `call_${i}`,
                  name: c.function.name,
                  arguments: c.function.arguments ?? "{}",
                },
              ]
            : [],
        ),
      };
    },
  };
}
