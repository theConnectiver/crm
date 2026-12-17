import { describe, expect, it } from "vitest";
import { viaStalwart } from "../src/admin/shared.ts";
import { HttpError } from "../src/errors.ts";
import { JmapNetworkError, JmapTimeoutError } from "../src/stalwart/errors.ts";
import {
  StalwartAdminConfigError,
  StalwartAdminKeyRefusedError,
  StalwartAdminNotConfiguredError,
} from "../src/stalwart/admin/errors.ts";
import { makeAdminApp } from "./admin-helpers.ts";

describe("administration: upstream failures", () => {
  it("answers 503 with the stable code `unreachable` when Stalwart is down", async () => {
    // Arrange
    const { app, root, fake } = await makeAdminApp();
    await fake.close();

    // Act
    const res = await app.inject({
      url: "/api/admin/reports/dmarc/received",
      headers: root.headers,
    });

    // Assert
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe("unreachable");
  });
});

describe("viaStalwart: every upstream failure keeps its stable code", () => {
  it.each([
    [
      "not configured",
      new StalwartAdminNotConfiguredError(),
      503,
      "not_configured",
    ],
    [
      "bad configuration",
      new StalwartAdminConfigError("bad url"),
      503,
      "config",
    ],
    ["key refused", new StalwartAdminKeyRefusedError(), 503, "key_refused"],
    ["timeout", new JmapTimeoutError(100), 504, "timeout"],
    ["unreachable", new JmapNetworkError("ECONNREFUSED"), 503, "unreachable"],
  ])("maps %s to status %i and code %s", async (_name, error, status, code) => {
    // Arrange
    const run = () => Promise.reject(error);

    // Act
    const failure = await viaStalwart(run).catch((e: unknown) => e);

    // Assert
    expect(failure).toBeInstanceOf(HttpError);
    expect((failure as HttpError).statusCode).toBe(status);
    expect((failure as HttpError).code).toBe(code);
  });

  it("never leaks the refused administration key in the message", async () => {
    const failure = await viaStalwart(() =>
      Promise.reject(new StalwartAdminKeyRefusedError()),
    ).catch((e: unknown) => e as HttpError);

    expect(failure.message).toBe("Mail server unavailable");
  });

  it("keeps an HttpError raised by the handler untouched", async () => {
    const original = new HttpError(409, "Conflict");

    const failure = await viaStalwart(() => Promise.reject(original)).catch(
      (e: unknown) => e,
    );

    expect(failure).toBe(original);
  });
});

describe("administration routes: Stalwart down", () => {
  it.each(["/api/admin/domains", "/api/admin/accounts", "/api/admin/queue"])(
    "answers %s with 503 and the code `unreachable`",
    async (url) => {
      // Arrange
      const { app, root, fake } = await makeAdminApp();
      await fake.close();

      // Act
      const res = await app.inject({ url, headers: root.headers });

      // Assert
      expect(res.statusCode).toBe(503);
      expect(res.json().code).toBe("unreachable");
    },
  );
});
