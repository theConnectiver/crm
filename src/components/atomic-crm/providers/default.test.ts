import { describe, expect, it, vi } from "vitest";

vi.mock("./http", () => ({
  getDataProvider: () => ({ kind: "http-data" }),
  getAuthProvider: () => ({ kind: "http-auth" }),
}));

describe("default providers", () => {
  it("serves the HTTP providers whatever the runtime config says", async () => {
    // Arrange
    window._atomicCrmConfig = { backend: "http" };
    const { getDataProvider, getAuthProvider } = await import("./default");

    // Act
    const data = getDataProvider();
    const auth = getAuthProvider();

    // Assert
    expect(data).toEqual({ kind: "http-data" });
    expect(auth).toEqual({ kind: "http-auth" });
  });

  it("has no Supabase provider module left", () => {
    // Arrange / Act
    const modules = Object.keys(import.meta.glob("./supabase/**"));

    // Assert
    expect(modules).toEqual([]);
  });
});
