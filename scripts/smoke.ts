// Smoke test against a running server: /healthz answers, and a protected route (/openapi.json) refuses an anonymous request.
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
    "/openapi.json refuses a request without credentials (guard is live)",
    async () => {
      const response = await fetch(`${base}/openapi.json`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status !== 401) {
        throw new Error(`GET /openapi.json answered ${response.status}`);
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
