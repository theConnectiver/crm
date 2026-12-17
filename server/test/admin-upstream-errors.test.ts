import { describe, expect, it } from "vitest";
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
