// E2E only, preloaded into the server by local-stack.ts (NODE_OPTIONS=--require).
// The endpoint guard only lets vendor push hosts through, and the sandbox has no
// route to them, so the HTTPS call of web-push is replaced by an instant 201.
// Everything else of the sender stays real: guard, limits, VAPID options,
// payload encoding, and the bookkeeping on the subscription row.
const { createRequire } = require("node:module");
const path = require("node:path");

const load = createRequire(path.join(process.cwd(), "package.json"));
const real = load("web-push");
// The real instance exports bound methods that cannot be reassigned, so the
// module cache entry is swapped for a copy with only sendNotification replaced.
load.cache[load.resolve("web-push")].exports = {
  ...real,
  sendNotification: async () => ({ statusCode: 201, body: "", headers: {} }),
};
