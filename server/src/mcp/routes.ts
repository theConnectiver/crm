// See adr/ADR-020-mcp-server-from-openapi.md
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { audienceServes } from "../oauth/resource.ts";
import { ACCESS_PREFIX } from "../oauth/store.ts";
import { createMcpServer } from "./server.ts";

const BEARER = /^Bearer\s+\S+$/i;

export type McpRoutesOptions = {
  /** Public origin of this server (API_PUBLIC_URL); derived from the request when unset. */
  publicUrl?: string;
  now?: () => number;
};

function originOf(request: FastifyRequest, publicUrl?: string): string {
  return publicUrl ?? `${request.protocol}://${request.host}`;
}

/**
 * POST /mcp: Streamable HTTP, stateless, JSON answers. The route itself never
 * decides access: any Bearer header is passed through to the real routes,
 * which accept or refuse it. No Bearer: 401 pointing at the protected-resource
 * metadata (RFC 9728).
 */
export async function mcpRoutes(
  app: FastifyInstance,
  { publicUrl, now }: McpRoutesOptions,
): Promise<void> {
  const errorBody = z.object({
    statusCode: z.number(),
    error: z.string(),
    message: z.string(),
  });
  // `public`: the guard lets /mcp through; every tool call is guarded by its own route.
  const config = { public: true } as const;

  const unauthenticated = (request: FastifyRequest, reply: FastifyReply) =>
    reply
      .code(401)
      .header(
        "www-authenticate",
        `Bearer resource_metadata="${originOf(request, publicUrl)}/.well-known/oauth-protected-resource"`,
      )
      .send({
        statusCode: 401,
        error: "Unauthorized",
        message: "Authentication required: send Authorization: Bearer <token>.",
      });

  app.post(
    "/mcp",
    {
      config,
      schema: {
        tags: ["mcp"],
        summary: "Model Context Protocol endpoint (Streamable HTTP, stateless)",
        body: z
          .unknown()
          .describe("A JSON-RPC 2.0 message of the Model Context Protocol."),
        response: { 200: z.unknown(), 401: errorBody },
      },
      // The SDK parses JSON-RPC itself; Fastify only has to hand the parsed body over.
      bodyLimit: 1024 * 1024,
    },
    async (request, reply) => {
      const authorization = request.headers.authorization;
      if (!authorization || !BEARER.test(authorization)) {
        return unauthenticated(request, reply);
      }
      // Fail early on a token that is unknown, expired or revoked: tools/list
      // would otherwise answer without ever reaching a guarded route.
      const secret = /^Bearer\s+(\S+)$/i.exec(authorization)![1]!;
      const access = secret.startsWith(ACCESS_PREFIX)
        ? app.oauth.verifyAccess(secret)
        : undefined;
      const live = secret.startsWith(ACCESS_PREFIX)
        ? access !== undefined &&
          audienceServes(access.resource, originOf(request, publicUrl), "mcp")
        : app.tokens.verify(secret) !== undefined;
      if (!live) {
        return reply
          .code(401)
          .header(
            "www-authenticate",
            `Bearer error="invalid_token", resource_metadata="${originOf(request, publicUrl)}/.well-known/oauth-protected-resource"`,
          )
          .send({
            statusCode: 401,
            error: "Unauthorized",
            message: "The token is invalid, expired or revoked.",
          });
      }
      const server = createMcpServer(
        app,
        { authorization, ip: request.ip },
        now,
      );
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      await server.connect(transport);
      const headers = new Headers();
      for (const [k, v] of Object.entries(request.headers)) {
        if (typeof v === "string") headers.set(k, v);
      }
      const response = await transport.handleRequest(
        new Request(`${originOf(request, publicUrl)}/mcp`, {
          method: "POST",
          headers,
          body: JSON.stringify(request.body),
        }),
        { parsedBody: request.body },
      );
      reply.code(response.status as 200);
      response.headers.forEach((value, key) => void reply.header(key, value));
      const text = await response.text();
      await server.close();
      return reply.send(text);
    },
  );

  // Stateless server: no stream to open and no session to end.
  // The auth check runs before the method check, so an anonymous client still
  // gets the 401 + WWW-Authenticate it needs to discover the authorization server.
  const notAllowed = async (request: FastifyRequest, reply: FastifyReply) => {
    const authorization = request.headers.authorization;
    if (!authorization || !BEARER.test(authorization)) {
      return unauthenticated(request, reply);
    }
    return reply.code(405).header("allow", "POST").send({
      statusCode: 405,
      error: "Method Not Allowed",
      message: "This MCP endpoint is stateless: use POST.",
    });
  };
  const methodSchema = {
    tags: ["mcp"],
    summary: "Not supported (stateless MCP endpoint)",
    response: { 401: errorBody, 405: errorBody },
  };
  app.get("/mcp", { config, schema: methodSchema }, notAllowed);
  app.delete("/mcp", { config, schema: methodSchema }, notAllowed);
}
