import { describe, expect, it } from "vitest";
import { isAllowedPushEndpoint } from "../src/push/endpointGuard.ts";

const allowed = [
  "https://web.push.apple.com/abc",
  "https://fcm.googleapis.com/fcm/send/abc",
  "https://updates.push.services.mozilla.com/wpush/v2/abc",
  "https://other.push.services.mozilla.com/x",
  "https://db5p.notify.windows.com/?token=abc",
  "https://WEB.PUSH.APPLE.COM:443/abc",
];
const refused: [string, string][] = [
  ["http scheme", "http://web.push.apple.com/abc"],
  ["unknown host", "https://evil.example/abc"],
  [
    "suffix as a label of another domain",
    "https://x.push.apple.com.evil.com/a",
  ],
  ["no label boundary", "https://evilpush.apple.com/a"],
  ["bare suffix domain", "https://push.apple.com/a"],
  ["exact host as subdomain prefix", "https://fcm.googleapis.com.evil.com/a"],
  ["subdomain of an exact host", "https://x.fcm.googleapis.com/a"],
  ["trailing dot", "https://fcm.googleapis.com./a"],
  ["IPv4 literal", "https://142.250.1.1/a"],
  ["IPv6 literal", "https://[::1]/a"],
  ["credentials", "https://user:pw@web.push.apple.com/a"],
  ["username only", "https://user@web.push.apple.com/a"],
  ["port 8443", "https://web.push.apple.com:8443/a"],
  ["host hidden in userinfo", "https://web.push.apple.com@evil.com/a"],
  ["not a URL", "not a url"],
  ["empty", ""],
  ["too long", `https://web.push.apple.com/${"a".repeat(2048)}`],
];

describe("isAllowedPushEndpoint", () => {
  it.each(allowed)("accepts %s", (url) => {
    expect(isAllowedPushEndpoint(url)).toBe(true);
  });
  it.each(refused)("refuses %s", (_name, url) => {
    expect(isAllowedPushEndpoint(url)).toBe(false);
  });
});
