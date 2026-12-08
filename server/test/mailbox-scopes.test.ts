import { describe, expect, it } from "vitest";
import { findSensitive } from "../src/approvals/sensitive.ts";
import { SCOPE_LABELS, satisfies, scopeFor } from "../src/oauth/scopes.ts";

const MAILBOX_ROUTES = [
  ["POST", "/api/phones/app-passwords/:accountId"],
  ["DELETE", "/api/phones/app-passwords/:accountId/:passwordId"],
  ["POST", "/api/settings/accounts/:accountId/filters"],
  ["PUT", "/api/settings/accounts/:accountId/filters/:filterId"],
  ["PATCH", "/api/settings/accounts/:accountId/filters/:filterId"],
  ["DELETE", "/api/settings/accounts/:accountId/filters/:filterId"],
  ["PUT", "/api/settings/accounts/:accountId/auto-reply"],
] as const;

describe("mailbox access hidden behind settings", () => {
  it.each(MAILBOX_ROUTES)(
    "%s %s needs mail:send, not settings:write",
    (method, url) => {
      const needs = scopeFor(method, url, undefined)!.all;
      expect(needs).toContain("mail:send");
      expect(satisfies(["settings:write"], needs[0]!)).toBe(false);
      expect(satisfies(["mail:send"], "mail:send")).toBe(true);
    },
  );

  it.each(MAILBOX_ROUTES)("%s %s is held for approval", (method, url) => {
    expect(findSensitive(method, url, {})).toBeDefined();
  });

  it("lists app passwords under mail:send as well", () => {
    expect(
      scopeFor("GET", "/api/phones/app-passwords/:accountId", undefined)?.all,
    ).toEqual(["mail:send"]);
  });

  it("still lets settings:write change plain settings", () => {
    expect(
      scopeFor(
        "PUT",
        "/api/settings/accounts/:accountId/identities/:identityId/signature",
        undefined,
      )?.all,
    ).toEqual(["settings:write"]);
  });

  it("tells the user that mail:send covers filters, auto-reply and app passwords", () => {
    expect(SCOPE_LABELS["mail:send"]).toMatch(/filtres/);
    expect(SCOPE_LABELS["settings:write"]).toMatch(
      /sans accès à la messagerie/,
    );
  });
});
