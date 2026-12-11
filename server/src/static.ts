import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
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
  // The build uses relative asset URLs ("./assets/..."). Under /book/<token>
  // they would resolve to /book/assets/..., so that shell uses absolute URLs
  // (a <base> tag is ignored: the shell CSP sets base-uri 'none').
  const bookShell = shell.replaceAll('="./', '="/');
  const sendShell = (request: FastifyRequest, reply: FastifyReply) =>
    reply
      .code(200)
      .type("text/html; charset=utf-8")
      .header("cache-control", "no-store")
      .send(
        (request.url.startsWith("/book/") ? bookShell : shell).replaceAll(
          NONCE_MARKER,
          request.cspNonce,
        ),
      );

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
        else if (path === join(dir, "manifest.json")) {
          reply.header("content-type", "application/manifest+json");
          reply.header("cache-control", "no-cache");
        }
      },
    });
    files.get("/", { config: { public: true } }, (request, reply) =>
      sendShell(request, reply),
    );
  });
  app.decorate("serveSpa", (request, reply) => sendShell(request, reply));
};

// Not encapsulated: the not-found handler on the root instance must see `serveSpa`.
(staticRoutes as unknown as Record<symbol, boolean>)[
  Symbol.for("skip-override")
] = true;
