// Run after `npm run build`: the precache manifest of dist/sw.js must hold no
// html entry and must not hold config.js.
import { readFileSync } from "node:fs";

const sw = readFileSync(process.argv[2] ?? "dist/sw.js", "utf8");
const urls = [...sw.matchAll(/"?url"?:\s*"([^"]+)"/g)].map((m) => m[1]);
const bad = urls.filter(
  (u) => /\.html?$/.test(u) || /(^|\/)config\.js$/.test(u),
);
if (urls.length === 0 || bad.length > 0) {
  console.error(
    urls.length === 0 ? "empty precache manifest" : `forbidden: ${bad}`,
  );
  process.exit(1);
}
console.warn(`precache ok: ${urls.length} entries, no html, no config.js`);
