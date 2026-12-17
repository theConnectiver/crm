import { describe, expect, it } from "vitest";
import { createHttpDataProvider } from "./dataProvider";

describe("user management capability", () => {
  it("is off for the server data provider, whose user routes do not exist", () => {
    const provider = createHttpDataProvider({ baseUrl: "http://localhost" });

    expect(provider.canManageUsers).toBe(false);
  });
});
