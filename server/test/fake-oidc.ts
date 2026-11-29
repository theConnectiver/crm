import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { SignJWT, exportJWK, generateKeyPair, type JWK } from "jose";

export const CLIENT_ID = "crm";
export const ADMIN_SUB = "admin-sub-1";

/** What the next ID token should look like; tests override single fields. */
export type TokenPlan = {
  issuer?: string;
  audience?: string;
  email?: string;
  accountId?: string;
  nonce?: string;
  expiresIn?: number;
  signWithOtherKey?: boolean;
  sub?: string;
  emailVerified?: boolean;
  /** Omit the email claim entirely (some providers send none). */
  omitEmail?: boolean;
  /** Several audiences; `azp` is added only when given. */
  audiences?: readonly string[];
  azp?: string;
  /** Forged tokens: unsigned, or HS256 keyed with the public JWK. */
  forge?: "none" | "hs256-public-key";
};

const b64 = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

export type FakeProvider = Awaited<ReturnType<typeof startFakeProvider>>;

/** A local OIDC provider: discovery, JWKS and a token endpoint that checks PKCE. */
export async function startFakeProvider() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const jwk: JWK = {
    ...(await exportJWK(publicKey)),
    kid: "k1",
    alg: "RS256",
    use: "sig",
  };
  const codes = new Map<string, { challenge: string; nonce: string }>();
  const state = {
    down: false,
    plan: {} as TokenPlan,
    tokenRequests: 0,
    lastTokenRequest: undefined as URLSearchParams | undefined,
    lastTokenAuthorization: undefined as string | undefined,
  };
  let issuer = "";

  const server: Server = createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (state.down) return send(503, { error: "down" });
    const url = new URL(req.url ?? "/", issuer);
    if (url.pathname === "/.well-known/openid-configuration") {
      return send(200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
      });
    }
    if (url.pathname === "/jwks") return send(200, { keys: [jwk] });
    if (url.pathname === "/token" && req.method === "POST") {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", async () => {
        state.tokenRequests++;
        const form = new URLSearchParams(raw);
        state.lastTokenRequest = form;
        state.lastTokenAuthorization = req.headers.authorization;
        const entry = codes.get(form.get("code") ?? "");
        codes.delete(form.get("code") ?? "");
        const verifier = form.get("code_verifier") ?? "";
        const challenge = createHash("sha256")
          .update(verifier)
          .digest("base64url");
        if (!entry || entry.challenge !== challenge) {
          return send(400, { error: "invalid_grant" });
        }
        const plan = state.plan;
        const claims = {
          ...(plan.omitEmail
            ? {}
            : { email: plan.email ?? "admin@cosmohpi.com" }),
          nonce: plan.nonce ?? entry.nonce,
          ...(plan.emailVerified === undefined
            ? {}
            : { email_verified: plan.emailVerified }),
          ...(plan.accountId ? { accountId: plan.accountId } : {}),
          ...(plan.azp ? { azp: plan.azp } : {}),
        };
        const exp = Math.floor(Date.now() / 1000) + (plan.expiresIn ?? 300);
        let idToken: string;
        if (plan.forge === "none") {
          idToken = `${b64({ alg: "none", typ: "JWT" })}.${b64({
            ...claims,
            iss: issuer,
            aud: CLIENT_ID,
            sub: plan.sub ?? ADMIN_SUB,
            iat: exp - 300,
            exp,
          })}.`;
        } else {
          const signer = new SignJWT(claims)
            .setIssuer(plan.issuer ?? issuer)
            .setAudience(
              plan.audiences
                ? [...plan.audiences]
                : (plan.audience ?? CLIENT_ID),
            )
            .setSubject(plan.sub ?? ADMIN_SUB)
            .setIssuedAt()
            .setExpirationTime(exp);
          idToken =
            plan.forge === "hs256-public-key"
              ? await signer
                  .setProtectedHeader({ alg: "HS256", kid: "k1" })
                  .sign(Buffer.from(JSON.stringify(jwk)))
              : await signer
                  .setProtectedHeader({ alg: "RS256", kid: "k1" })
                  .sign(plan.signWithOtherKey ? other.privateKey : privateKey);
        }
        send(200, {
          id_token: idToken,
          token_type: "Bearer",
          access_token: "unused",
        });
      });
      return;
    }
    send(404, {});
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    issuer,
    state,
    /** Play the browser's visit to /authorize: returns the code the provider issues. */
    authorize(location: string): { code: string; state: string } {
      const url = new URL(location);
      const code = `code-${codes.size}-${Math.random().toString(36).slice(2)}`;
      codes.set(code, {
        challenge: url.searchParams.get("code_challenge") ?? "",
        nonce: url.searchParams.get("nonce") ?? "",
      });
      return { code, state: url.searchParams.get("state") ?? "" };
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
