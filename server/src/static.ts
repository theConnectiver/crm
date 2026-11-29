import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { NONCE_MARKER } from "./security/headers.ts";

const IMMUTABLE = "public, max-age=31536000, immutable";

/**
 * Serve the built front. Unknown browser routes fall back to index.html.
 * index.html carries a nonce marker that is replaced on every response, so it
 * is never served as a plain file and never cached.
 */
export const staticRoutes: FastifyPluginAsync<{ root: string }> = async (
  app,
  { root },
) => {
  const dir = resolve(root);
  const shell = readFileSync(join(dir, "index.html"), "utf8");
  const sendShell = (nonce: string, reply: FastifyReply) =>
    reply
      .code(200)
      .type("text/html; charset=utf-8")
      .header("cache-control", "no-store")
      .send(shell.replaceAll(NONCE_MARKER, nonce));

  // Encapsulated: the routes of the plugin below are marked public, and only these.
  await app.register(async (files) => {
    files.addHook("onRoute", (route) => {
      route.config = { ...route.config, public: true };
    });
    await files.register(fastifyStatic, {
      root: dir,
      wildcard: true,
      index: false,
      cacheControl: false,
      allowedPath: (path) => path !== "/index.html",
      setHeaders: (reply, path) => {
        if (path.startsWith(join(dir, "assets") + "/"))
          reply.header("cache-control", IMMUTABLE);
      },
    });
    files.get("/", { config: { public: true } }, (request, reply) =>
      sendShell(request.cspNonce, reply),
    );
  });
  app.decorate("serveSpa", (request, reply) =>
    sendShell(request.cspNonce, reply),
  );
};

// Not encapsulated: the not-found handler on the root instance must see `serveSpa`.
(staticRoutes as unknown as Record<symbol, boolean>)[
  Symbol.for("skip-override")
] = true;
