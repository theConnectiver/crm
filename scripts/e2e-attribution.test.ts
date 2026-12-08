import { describe, expect, it } from "vitest";
import { accountsNamed } from "../e2e/multi-user/fixture/attribution.ts";

const body = (value: unknown) => Buffer.from(JSON.stringify(value));
const basic = (user: string) =>
  `Basic ${Buffer.from(`${user}:pw`).toString("base64")}`;

describe("accountsNamed", () => {
  it("attributes a CalDAV home named by its percent-encoded address to B", () => {
    expect(
      accountsNamed(
        "/dav/cal/b%40example.test/default/",
        Buffer.alloc(0),
        undefined,
      ),
    ).toEqual(["acc-b"]);
  });

  it("attributes a CalDAV path naming the account by its plain name", () => {
    expect(
      accountsNamed("/dav/cal/a/default/", Buffer.alloc(0), undefined),
    ).toEqual(["acc-a"]);
  });

  it("attributes JMAP bodies by accountId, including a percent-encoded one", () => {
    expect(
      accountsNamed(
        "/jmap",
        body({ methodCalls: [["Email/get", { accountId: "acc-b" }, "0"]] }),
        undefined,
      ),
    ).toEqual(["acc-b"]);
    expect(
      accountsNamed("/jmap", Buffer.from("accountId=acc%2Da"), undefined),
    ).toEqual(["acc-a"]);
  });

  it("attributes a Basic sign-in by its user and leaves bearer-only requests unattributed", () => {
    expect(
      accountsNamed("/api/auth", Buffer.alloc(0), basic("a@example.test")),
    ).toEqual(["acc-a"]);
    expect(accountsNamed("/jmap/session", Buffer.alloc(0), "Bearer k")).toEqual(
      [],
    );
  });

  it("survives a malformed percent sequence", () => {
    expect(
      accountsNamed("/dav/cal/%E0%A4%A/", Buffer.alloc(0), undefined),
    ).toEqual([]);
  });

  it("does not attribute acc-contact to acc-c", () => {
    expect(
      accountsNamed("/jmap", body({ accountId: "acc-contact" }), undefined),
    ).toEqual([]);
    expect(
      accountsNamed("/jmap", body({ accountId: "acc-c" }), undefined),
    ).toEqual(["acc-c"]);
  });

  it("matches addresses on a boundary: bb@example.test is not b@example.test", () => {
    expect(
      accountsNamed("/x", Buffer.from("to=bb@example.test"), undefined),
    ).toEqual([]);
    expect(
      accountsNamed("/x", Buffer.from("to=b@example.test"), undefined),
    ).toEqual(["acc-b"]);
  });

  it("attributes ids derived from an account id to that account", () => {
    expect(
      accountsNamed(
        "/jmap",
        body({ accountId: "acc-a", calendarId: "acc-b-cal" }),
        undefined,
      ),
    ).toEqual(["acc-a", "acc-b"]);
    expect(
      accountsNamed("/jmap", body({ calendarId: "acc-b-work" }), undefined),
    ).toEqual(["acc-b"]);
  });

  it("does not attribute acc-contact to acc-c", () => {
    expect(
      accountsNamed("/jmap", body({ accountId: "acc-contact" }), undefined),
    ).toEqual([]);
  });
});
