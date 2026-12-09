// fetch over node:https whose sockets only connect to a checked public address
// (connect-time pin: DNS rebinding and private ranges are refused before any
// connection). Wrapped by createEgressFetch, which refuses foreign hosts first.
import { request } from "node:https";
import { createPinnedAgent, type Resolver } from "../push/pinnedAgent.ts";

const MAX_RESPONSE_BYTES = 64 * 1024;
const TIMEOUT_MS = 10_000;

export function createPinnedFetch(resolver?: Resolver): typeof fetch {
  const agent = createPinnedAgent(resolver);
  return (input, init) =>
    new Promise<Response>((resolve, reject) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.protocol !== "https:") {
        reject(new Error("webhooks must use https"));
        return;
      }
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
      const req = request(
        url,
        { method: init?.method ?? "POST", headers, agent, timeout: TIMEOUT_MS },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          res.on("data", (c: Buffer) => {
            size += c.length;
            if (size <= MAX_RESPONSE_BYTES) chunks.push(c);
          });
          res.on("end", () => {
            const h = new Headers();
            for (const [k, v] of Object.entries(res.headers)) {
              if (typeof v === "string") h.set(k, v);
            }
            const status = res.statusCode ?? 0;
            const nullBody = status < 200 || status === 204 || status === 304;
            resolve(
              new Response(nullBody ? null : Buffer.concat(chunks), {
                status,
                headers: h,
              }),
            );
          });
          res.on("error", reject);
        },
      );
      req.on("timeout", () => req.destroy(new Error("webhook timeout")));
      req.on("error", reject);
      req.end(init?.body ? Buffer.from(init.body as ArrayBuffer) : undefined);
    });
}
