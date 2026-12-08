import type { BenchTool, ModelAdapter, ToolCall } from "./types.ts";

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const SYSTEM =
  "Tu es l'assistant d'un CRM. Réponds en appelant exactement un outil.";

/** OpenAI-compatible chat-completions with tools. The URL comes from configuration (AI-1). */
export function openAiAdapter(opts: {
  url: string;
  model: string;
  apiKey?: string;
  fetch?: Fetch;
}): ModelAdapter {
  const doFetch: Fetch = opts.fetch ?? ((u, i) => fetch(u, i));
  return {
    async complete({ prompt, tools }): Promise<ToolCall | undefined> {
      const res = await doFetch(opts.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(opts.apiKey ? { authorization: `Bearer ${opts.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: opts.model,
          temperature: 0,
          tool_choice: "required",
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: prompt },
          ],
          tools: tools.map((t: BenchTool) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description,
              parameters: t.inputSchema,
            },
          })),
        }),
      });
      if (!res.ok) throw new Error(`model endpoint answered ${res.status}`);
      const data = (await res.json()) as {
        choices?: {
          message?: {
            tool_calls?: { function?: { name?: string; arguments?: string } }[];
          };
        }[];
      };
      const fn = data.choices?.[0]?.message?.tool_calls?.[0]?.function;
      if (!fn?.name) return undefined;
      const parsed: unknown = JSON.parse(fn.arguments ?? "{}");
      const args =
        typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};
      return { name: fn.name, arguments: args };
    },
  };
}
