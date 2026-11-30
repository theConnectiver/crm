import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE } from "../../server/src/auth/session.ts";
import { buildApp } from "../../server/src/app.ts";
import { loadConfig } from "../../server/src/config.ts";
import { migrate } from "../../server/src/db/migrate.ts";
import { openDatabase } from "../../server/src/db/open.ts";
import { createEgressFetch } from "../../server/src/net/egress.ts";
import { startFakeAdminServer } from "../../server/test/fixtures/stalwart-admin-server.ts";
import { selectChecks, type Change } from "./affected.ts";
import {
  describeLeaks,
  emptySurfaces,
  fakeSecret,
  findLeaks,
  secretForms,
} from "./secretLeak.ts";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

// A Stalwart stand-in that records everything it receives.
async function recordingPeer() {
  const seen = emptySurfaces();
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      seen.urls.push(req.url ?? "");
      seen.headers.push({ ...req.headers });
      seen.bodies.push(Buffer.concat(chunks).toString("utf8"));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ type: "failure" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  return {
    seen,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  };
}

describe("secret leak helper", () => {
  it("finds a planted secret in a log line, a URL, a header and a body", () => {
    const secret = fakeSecret("probe");
    const surfaces = {
      logs: [`{"msg":"started with ${secret}"}`],
      urls: [`/api/x?key=${secret}`],
      headers: [{ "x-debug": secret }],
      bodies: [`{"token":"${secret}"}`],
    };

    const leaks = findLeaks([secret], surfaces);

    expect(leaks.map((leak) => leak.surface).sort()).toEqual([
      "bodies",
      "headers",
      "logs",
      "urls",
    ]);
  });

  it("finds the secret once it is URL-encoded, JSON-escaped or base64-encoded", () => {
    const secret = `${fakeSecret("probe")}/a+b="c"`;
    const forms = secretForms(secret);

    for (const [form, value] of Object.entries(forms)) {
      const leaks = findLeaks([secret], {
        ...emptySurfaces(),
        logs: [`line ${value}`],
      });
      expect(leaks.map((leak) => leak.form)).toContain(form);
    }
  });

  it("reports nothing for surfaces without the secret", () => {
    const secret = fakeSecret("probe");
    const leaks = findLeaks([secret], {
      logs: ['{"msg":"ready"}'],
      urls: ["/healthz"],
      headers: [{ accept: "application/json" }],
      bodies: ['{"ok":true}'],
    });
    expect(leaks).toEqual([]);
  });

  it("never prints the secret in its failure message", () => {
    const secret = fakeSecret("probe");
    const leaks = findLeaks([secret], {
      ...emptySurfaces(),
      logs: [secret],
    });
    expect(describeLeaks(leaks)).toBe("logs[0] (raw)");
  });

  it("generates a different value on every call", () => {
    expect(fakeSecret("probe")).not.toBe(fakeSecret("probe"));
  });
});

describe("secrets planted in the server environment", () => {
  async function runServer() {
    const peer = await recordingPeer();
    const planted = {
      session: fakeSecret("session").padEnd(40, "0"),
      serviceToken: fakeSecret("service-token"),
      adminKey: fakeSecret("admin-key"),
      // An unrelated variable: the server has no reason to read it at all.
      canary: fakeSecret("canary"),
    };
    // Planted in the real process environment, where any code could read it.
    process.env.CI_CANARY_SECRET = planted.canary;
    cleanups.push(() => {
      delete process.env.CI_CANARY_SECRET;
    });
    const dir = mkdtempSync(join(tmpdir(), "crm-secret-leak-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const config = loadConfig({
      NODE_ENV: "test",
      DATABASE_PATH: join(dir, "crm.db"),
      ATTACHMENTS_DIR: join(dir, "attachments"),
      SESSION_SECRET: planted.session,
      STALWART_SERVICE_TOKEN: planted.serviceToken,
      STALWART_INTERNAL_URL: peer.url,
      STALWART_ADMIN_KEY: planted.adminKey,
      CI_CANARY_SECRET: planted.canary,
    });
    const db = openDatabase(config.databasePath);
    migrate(db);
    const logs: string[] = [];
    const app = await buildApp({ config, db, logSink: (l) => logs.push(l) });
    cleanups.push(async () => {
      await app.close();
      db.close();
    });

    const urls: string[] = [];
    const headers: Record<string, string | string[] | number | undefined>[] =
      [];
    const bodies: string[] = [];
    const call = async (opts: {
      method: "GET" | "POST";
      url: string;
      payload?: object | string;
    }) => {
      const res = await app.inject(opts);
      urls.push(opts.url);
      headers.push({ ...res.headers });
      bodies.push(res.body);
    };
    await call({ method: "GET", url: "/healthz" });
    await call({ method: "GET", url: "/api/contacts" });
    await call({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "someone@example.test", password: "wrong-password-1!" },
    });
    // A server error whose text could carry configuration.
    await call({ method: "POST", url: "/api/auth/login", payload: "not json" });
    return { planted, peer, logs, urls, headers, bodies };
  }

  it("never reach logs, URLs, headers or bodies, in or out of the server", async () => {
    const { planted, peer, logs, urls, headers, bodies } = await runServer();
    const everywhere = [planted.session, planted.canary];

    const leaks = findLeaks(everywhere, {
      logs,
      urls: [...urls, ...peer.seen.urls],
      headers: [...headers, ...peer.seen.headers],
      bodies: [...bodies, ...peer.seen.bodies],
    });

    expect(logs.length).toBeGreaterThan(0);
    expect(peer.seen.urls.length).toBeGreaterThan(0);
    expect(describeLeaks(leaks)).toBe("");
  });

  it("is red when a secret is injected into a log line or a request", async () => {
    const { planted, peer, logs, urls, headers, bodies } = await runServer();
    const watched = [planted.session, planted.canary];
    const surfaces = {
      logs,
      urls: [...urls, ...peer.seen.urls],
      headers: [...headers, ...peer.seen.headers],
      bodies: [...bodies, ...peer.seen.bodies],
    };
    expect(findLeaks(watched, surfaces)).toEqual([]);

    const inLog = findLeaks(watched, {
      ...surfaces,
      logs: [...logs, `{"level":30,"msg":"boot ${planted.canary}"}`],
    });
    const inRequest = findLeaks(watched, {
      ...surfaces,
      urls: [...surfaces.urls, `/api/contacts?key=${planted.session}`],
      headers: [...surfaces.headers, { "x-forwarded-key": planted.canary }],
    });

    expect(inLog.map((leak) => leak.surface)).toEqual(["logs"]);
    expect(inRequest.map((leak) => leak.surface).sort()).toEqual([
      "headers",
      "urls",
    ]);
  });
});

// A Stalwart stand-in in front of the fake administration server. It records
// every request in full (headers included), answers the sign-in endpoint with
// a success, and hands everything else to the fake, which checks the key.
async function stalwartPeer(adminKey: string, password: string) {
  const admin = await startFakeAdminServer({ key: adminKey });
  const seen = emptySurfaces();
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      seen.urls.push(req.url ?? "");
      seen.headers.push({ ...req.headers });
      seen.bodies.push(body.toString("utf8"));
      if (req.method === "POST" && req.url === "/api/auth") {
        const asked = JSON.parse(body.toString("utf8")) as {
          accountSecret?: string;
        };
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            type:
              asked.accountSecret === password ? "authenticated" : "failure",
          }),
        );
        return;
      }
      const forward = http.request(
        `${admin.origin}${req.url}`,
        { method: req.method, headers: req.headers },
        (answer) => {
          res.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(res);
        },
      );
      forward.on("error", () => res.destroy());
      forward.end(body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(async () => {
    await new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
    await admin.close();
  });
  return {
    seen,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  };
}

describe("Stalwart credentials", () => {
  const PASSWORD = "correct horse battery staple 9!";
  const ADMIN_EMAIL = "admin@cosmohpi.com";

  async function runCredentialFlow() {
    const planted = {
      session: fakeSecret("session").padEnd(40, "0"),
      serviceToken: fakeSecret("service-token"),
      adminKey: fakeSecret("admin-key"),
    };
    const peer = await stalwartPeer(planted.adminKey, PASSWORD);
    // Every outbound request of the process, whatever code makes it.
    const realFetch = globalThis.fetch;
    const outbound: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      outbound.push(
        new URL(
          typeof input === "string" || input instanceof URL ? input : input.url,
        ).origin,
      );
      return realFetch(input, init);
    });
    cleanups.push(() => {
      vi.restoreAllMocks();
    });

    const dir = mkdtempSync(join(tmpdir(), "crm-secret-leak-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const config = loadConfig({
      NODE_ENV: "test",
      DATABASE_PATH: join(dir, "crm.db"),
      ATTACHMENTS_DIR: join(dir, "attachments"),
      SESSION_SECRET: planted.session,
      STALWART_URL: peer.url,
      // The configured Stalwart address is the one host allowed out.
      EGRESS_ALLOWED_HOSTS: "127.0.0.1",
      STALWART_SERVICE_TOKEN: planted.serviceToken,
      STALWART_INTERNAL_URL: peer.url,
      STALWART_ADMIN_KEY: planted.adminKey,
    });
    const db = openDatabase(config.databasePath);
    migrate(db);
    const logs: string[] = [];
    const app = await buildApp({ config, db, logSink: (l) => logs.push(l) });
    cleanups.push(async () => {
      await app.close();
      db.close();
    });

    const client = {
      urls: [] as string[],
      headers: [] as Record<string, unknown>[],
      bodies: [] as string[],
    };
    const call = async (opts: {
      method: "GET" | "POST";
      url: string;
      headers?: Record<string, string>;
      payload?: object;
    }) => {
      const res = await app.inject(opts);
      client.urls.push(opts.url);
      client.headers.push({ ...opts.headers, ...res.headers });
      client.bodies.push(res.body);
      return res;
    };

    // 1. A full login: Stalwart accepts the password, a session cookie is issued.
    const login = await call({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: ADMIN_EMAIL, password: PASSWORD },
    });
    const setCookies = [login.headers["set-cookie"]].flat().map(String);
    const cookie = setCookies
      .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
      ?.split(";")[0];
    // 2. An authenticated administration call: the admin key goes to Stalwart.
    const admin = cookie
      ? await call({
          method: "GET",
          url: "/api/admin/accounts",
          headers: {
            cookie,
            origin: "http://localhost:80",
            "sec-fetch-site": "same-origin",
          },
        })
      : undefined;
    // 3. A contact sync pass: the service token goes to Stalwart.
    
    await app.mirror?.tick().catch(() => undefined);
    // 4. A client presenting the service token to the CRM is refused.
    const bearer = await call({
      method: "GET",
      url: "/api/contacts",
      headers: { authorization: `Bearer ${planted.serviceToken}` },
    });
    return {
      planted,
      peer,
      logs,
      client,
      outbound,
      login,
      setCookies,
      admin,
      bearer,
    };
  }

  const authorizations = (headers: Record<string, unknown>[]) =>
    headers.map((h) => h.authorization).filter(Boolean);
  const withoutAuthorization = (headers: Record<string, unknown>[]) =>
    headers.map(({ authorization: _kept, ...others }) => others);

  it("reach the configured Stalwart address in the Authorization header, and nowhere else", async () => {
    const run = await runCredentialFlow();
    const { planted, peer, client } = run;

    // The flow really ran: login, session cookie, admin call, refused bearer.
    expect(run.login.statusCode).toBe(200);
    expect(run.setCookies).toHaveLength(1);
    expect(run.setCookies[0]).toMatch(new RegExp(`^${SESSION_COOKIE}=`));
    expect(run.admin?.statusCode).toBe(200);
    expect(run.bearer.statusCode).toBe(401);

    // Non-vacuous: the peer DID receive both credentials, as Bearer headers.
    const received = authorizations(peer.seen.headers);
    expect(received).toContain(`Bearer ${planted.adminKey}`);
    expect(received).toContain(`Bearer ${planted.serviceToken}`);
    // Only those two credentials, and only Bearer values, ever travel there.
    expect(
      received.filter(
        (v) =>
          v !== `Bearer ${planted.adminKey}` &&
          v !== `Bearer ${planted.serviceToken}`,
      ),
    ).toEqual([]);
    // The sign-in call carries no credential of ours.
    const signIn = peer.seen.urls.indexOf("/api/auth");
    expect(signIn).toBeGreaterThanOrEqual(0);
    expect(peer.seen.headers[signIn]!.authorization).toBeUndefined();

    // Every outbound request of the process went to that one address.
    expect(run.outbound.length).toBeGreaterThan(0);
    expect(new Set(run.outbound)).toEqual(new Set([peer.url]));

    // Nowhere else: not in logs, not in what the client sent or received
    // (bodies, headers, set-cookie), not in the peer's URLs, bodies or other
    // headers.
    const secrets = [planted.serviceToken, planted.adminKey];
    const leaks = findLeaks(secrets, {
      logs: run.logs,
      urls: [...client.urls, ...peer.seen.urls],
      headers: [
        ...client.headers.filter((h) => !h.authorization),
        ...withoutAuthorization(peer.seen.headers),
      ],
      bodies: [...client.bodies, ...peer.seen.bodies],
    });
    expect(run.logs.length).toBeGreaterThan(0);
    expect(describeLeaks(leaks)).toBe("");
  });

  it("would be caught if the detector looked at the Authorization header the peer receives", async () => {
    const { planted, peer } = await runCredentialFlow();

    const leaks = findLeaks([planted.adminKey, planted.serviceToken], {
      ...emptySurfaces(),
      headers: peer.seen.headers,
    });

    expect(new Set(leaks.map((leak) => leak.secret))).toEqual(
      new Set([planted.adminKey, planted.serviceToken]),
    );
  });
});

describe("egress to the configured Stalwart address only", () => {
  it("lets a request through to the configured host and blocks any other", async () => {
    const peer = await recordingPeer();
    const stranger = await recordingPeer();
    const planted = fakeSecret("service-token");
    const guarded = createEgressFetch({ allowedHosts: ["127.0.0.1"] });

    await guarded(`${peer.url}/api/auth`, {
      method: "POST",
      headers: { authorization: `Bearer ${planted}` },
      body: "{}",
    });
    // "localhost" is another host name for the same machine, not configured.
    await expect(
      guarded(
        `${stranger.url.replace("127.0.0.1", "localhost")}/collect?k=${planted}`,
        { method: "POST", body: planted },
      ),
    ).rejects.toThrow(/not in the allowlist/);

    expect(peer.seen.urls).toEqual(["/api/auth"]);
    expect(stranger.seen.urls).toEqual([]);
    expect(
      findLeaks([planted], {
        ...emptySurfaces(),
        urls: peer.seen.urls,
        bodies: peer.seen.bodies,
      }),
    ).toEqual([]);
  });

  it("keeps the egress test in the server test run for any live server code change", () => {
    const change = (path: string): Change[] => [{ status: "M", path }];
    for (const path of [
      "server/src/auth/session.ts",
      "server/src/mail/routes/index.ts",
    ]) {
      expect(selectChecks(change(path)).server.related).toContain(
        "test/egress.test.ts",
      );
    }
    // Listed once when the egress test itself also changed.
    const both = selectChecks([
      ...change("server/src/a.ts"),
      ...change("server/test/egress.test.ts"),
    ]);
    expect(
      both.server.related.filter((p) => p === "test/egress.test.ts"),
    ).toHaveLength(1);
    // Not for a configuration, migration-only or documentation change.
    expect(
      selectChecks(change("server/package.json")).server.related,
    ).not.toContain("test/egress.test.ts");
    expect(selectChecks(change("docs/a.md")).server.related).toEqual([]);
  });
});

describe("secrets in the repository", () => {
  // Formats of real credentials. A fake test value never has these prefixes.
  const CREDENTIAL_FORMATS: [string, RegExp][] = [
    [
      "private key block",
      /-----BEGIN (RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/,
    ],
    ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
    ["GitHub fine-grained token", /\bgithub_pat_[A-Za-z0-9_]{50,}\b/],
    ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
    ["OpenAI-style key", /\bsk-[A-Za-z0-9]{32,}\b/],
    ["AWS access key id", /\bAKIA[0-9A-Z]{16}\b/],
    ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
    ["CircleCI token", /\bCCIPAT_[A-Za-z0-9_]{20,}/],
    ["JSON web token", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\./],
  ];

  // The local Supabase stack of the upstream e2e setup publishes a demo
  // token (issuer "supabase-demo") and a public "sb_publishable_" key. Only
  // those exact lines are exempt in `.env.e2e`; anything else in it is scanned.
  const PUBLIC_DEMO_FILE = ".env.e2e";
  const isPublicDemoLine = (line: string): boolean => {
    if (
      /^\s*VITE_SB_PUBLISHABLE_KEY=sb_publishable_[A-Za-z0-9_-]+\s*$/.test(line)
    ) {
      return true;
    }
    const jwt =
      /^\s*[A-Z0-9_]+=(eyJ[A-Za-z0-9_-]+)\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+\s*$/.exec(
        line,
      );
    if (!jwt) return false;
    try {
      const payload = JSON.parse(
        Buffer.from(jwt[2]!, "base64url").toString("utf8"),
      ) as { iss?: unknown };
      return payload.iss === "supabase-demo";
    } catch {
      return false;
    }
  };
  const scannable = (file: string, text: string) =>
    file === PUBLIC_DEMO_FILE
      ? text
          .split("\n")
          .filter((line) => !isPublicDemoLine(line))
          .join("\n")
      : text;

  it("exempts only the public demo lines of .env.e2e, not the whole file", () => {
    const demo = Buffer.from('{"iss":"supabase-demo"}').toString("base64url");
    const real = Buffer.from('{"iss":"https://real.example"}').toString(
      "base64url",
    );
    const token = (payload: string) =>
      `eyJhbGciOiJFUzI1NiJ9.${payload}.c2lnbmF0dXJlLXNpZ25hdHVyZQ`;
    const text = [
      `SERVICE_ROLE_KEY=${token(demo)}`,
      "VITE_SB_PUBLISHABLE_KEY=sb_publishable_AbCdEf123456",
      `OTHER_KEY=${token(real)}`,
      "LEAK=-----BEGIN PRIVATE KEY-----",
    ].join("\n");

    const kept = scannable(PUBLIC_DEMO_FILE, text);

    expect(kept).not.toContain("SERVICE_ROLE_KEY");
    expect(kept).not.toContain("sb_publishable_");
    expect(kept).toContain("OTHER_KEY");
    expect(kept).toContain("LEAK=");
    expect(scannable("other.env", text)).toBe(text);
  });

  it("holds no value in the format of a real credential", () => {
    const files = execFileSync("git", ["ls-files", "-z"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    })
      .split("\0")
      // This file lists the formats; images and lockfiles carry no secret.
      .filter(
        (file) =>
          file !== "" &&
          file !== "scripts/ci/secretLeak.test.ts" &&
          !/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|pdf|svg)$/i.test(file) &&
          !/package-lock\.json$/.test(file),
      );

    const found: string[] = [];
    for (const file of files) {
      let text: string;
      try {
        text = readFileSync(file, "utf8");
      } catch {
        continue; // removed in the working tree
      }
      text = scannable(file, text);
      for (const [name, pattern] of CREDENTIAL_FORMATS) {
        if (pattern.test(text)) found.push(`${file}: ${name}`);
      }
    }
    expect(found).toEqual([]);
  });
});
