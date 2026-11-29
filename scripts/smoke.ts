// Smoke test against a running server: /healthz and /openapi.json.
//
//   node scripts/smoke.ts [base-url]      (default: SMOKE_URL or http://127.0.0.1:3000)
//
// Exit code 0 when every check passes, 1 otherwise. Sends no credentials.

const base = (
  process.argv[2] ??
  process.env.SMOKE_URL ??
  "http://127.0.0.1:3000"
).replace(/\/+$/, "");

async function getJson(path: string): Promise<unknown> {
  const response = await fetch(`${base}${path}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
  return response.json();
}

const checks: Array<[string, () => Promise<void>]> = [
  [
    "/healthz answers status ok",
    async () => {
      const body = (await getJson("/healthz")) as { status?: unknown };
      if (body.status !== "ok") throw new Error("status is not ok");
    },
  ],
  [
    "/openapi.json is an OpenAPI 3.1 document that lists /healthz",
    async () => {
      const doc = (await getJson("/openapi.json")) as {
        openapi?: unknown;
        paths?: Record<string, unknown>;
      };
      if (typeof doc.openapi !== "string" || !doc.openapi.startsWith("3.1")) {
        throw new Error(`unexpected openapi version: ${String(doc.openapi)}`);
      }
      if (!doc.paths || !("/healthz" in doc.paths)) {
        throw new Error("/healthz is missing from paths");
      }
    },
  ],
];

let failed = 0;
for (const [name, run] of checks) {
  try {
    await run();
    process.stdout.write(`ok   ${name}\n`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name}: ${(error as Error).message}`);
  }
}
process.exit(failed === 0 ? 0 : 1);
