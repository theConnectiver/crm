import { ACCOUNTS } from "./accounts.ts";

const decoded = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const escapeRe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// An id or address counts only when not part of a longer token. The trailing
// lookahead allows `-` so derived ids (`acc-b-cal`, `acc-b-work`) still name
// their account; the lookbehind keeps `-` so `acc-contact` never names `acc-c`.
// No ACCOUNTS id is a hyphen-prefix of another (acc-root, acc-a, acc-b, acc-c),
// so a derived id cannot be ambiguous; keep it that way when adding accounts.
const standalone = (value: string) =>
  new RegExp(`(?<![\\w.@-])${escapeRe(value)}(?![\\w.@])`);

/**
 * The suite's accounts a request concerns, by id, address or Stalwart name,
 * found in its path (raw and percent-decoded: CalDAV homes are
 * `/dav/cal/b%40example.test/`), its body (raw and decoded) and the user of a
 * Basic sign-in. Only the matched ids are kept: never a header value, a body
 * or a password.
 */
export const accountsNamed = (
  path: string,
  body: Buffer,
  authorization: string | undefined,
): string[] => {
  let user = "";
  if (authorization?.startsWith("Basic "))
    user = Buffer.from(authorization.slice(6), "base64")
      .toString("utf8")
      .split(":")[0];
  const rawBody = body.toString("utf8");
  const paths = [path, decoded(path)];
  const text = [path, ...paths.slice(1), rawBody, decoded(rawBody)].join("\n");
  return ACCOUNTS.filter(
    (a) =>
      standalone(a.id).test(text) ||
      standalone(a.email).test(text) ||
      user === a.name ||
      user === a.email ||
      paths.some((p) => new RegExp(`/${a.name}(/|$)`).test(p)),
  ).map((a) => a.id);
};
