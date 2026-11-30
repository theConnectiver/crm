import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../../server/src/app.ts";
import { loadConfig } from "../../server/src/config.ts";
import { migrate } from "../../server/src/db/migrate.ts";
import { openDatabase } from "../../server/src/db/open.ts";
import { createEgressFetch } from "../../server/src/net/egress.ts";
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

  it("keep the Stalwart credentials out of everything but the configured address", async () => {
    const { planted, peer, logs, urls, headers, bodies } = await runServer();
    // The service token and the administration key may only travel in the
    // request headers sent to the configured Stalwart address.
    const leaks = findLeaks([planted.serviceToken, planted.adminKey], {
      logs,
      urls: [...urls, ...peer.seen.urls],
      headers,
      bodies: [...bodies, ...peer.seen.bodies],
    });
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

  it("keeps the egress test in the server test run", () => {
    const egressTest = readFileSync("server/test/egress.test.ts", "utf8");
    expect(egressTest).toMatch(/createEgressFetch/);
    expect(egressTest).toMatch(/not call(ing)? fetch|opens no connection/);

    // The server job must run the whole server suite, or name the egress test.
    const config = readFileSync(".circleci/config.yml", "utf8")
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("#"))
      .join("\n");
    const serverJob = /\n {2}server:\n([\s\S]*?)(?=\n {2}\S|\nworkflows:)/.exec(
      config,
    )?.[1];
    expect(serverJob).toBeDefined();
    const runsAllTests =
      /command: npm test\s*$/m.test(serverJob!) && !/related/.test(serverJob!);
    expect(runsAllTests || /egress/.test(serverJob!)).toBe(true);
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
          // The public Supabase demo key of the local stack (issuer
          // "supabase-demo"), inherited from upstream; not a credential.
          file !== ".env.e2e" &&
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
      for (const [name, pattern] of CREDENTIAL_FORMATS) {
        if (pattern.test(text)) found.push(`${file}: ${name}`);
      }
    }
    expect(found).toEqual([]);
  });
});
