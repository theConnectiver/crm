import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "vitest-browser-react";

import { useImportFromJson } from "./useImportFromJson";

const create = vi.hoisted(() => vi.fn());

vi.mock("ra-core", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useDataProvider: () => ({ create }),
  useGetIdentity: () => ({ data: { id: 1 } }),
  useRefresh: () => () => undefined,
}));
vi.mock("../root/ConfigurationContext", () => ({
  useConfigurationContext: () => ({ companySectors: [] }),
}));

describe("useImportFromJson contacts", () => {
  beforeEach(() => {
    create.mockReset();
    create.mockResolvedValue({ data: { id: 10 } });
  });

  it("creates imported contacts without a last_seen, which is derived from activities", async () => {
    // Arrange
    const file = new File(
      [
        JSON.stringify({
          contacts: [
            {
              id: 1,
              first_name: "Ann",
              last_name: "Lee",
              created_at: "2020-01-01T00:00:00.000Z",
              updated_at: "2024-06-01T00:00:00.000Z",
            },
          ],
        }),
      ],
      "import.json",
    );
    const { result } = await renderHook(() => useImportFromJson());

    // Act
    await result.current[1](file);

    // Assert
    await vi.waitFor(() =>
      expect(create.mock.calls.some(([r]) => r === "contacts")).toBe(true),
    );
    const [, { data }] = create.mock.calls.find(([r]) => r === "contacts")!;
    expect(data.first_seen).toBe("2020-01-01T00:00:00.000Z");
    expect(data).not.toHaveProperty("last_seen");
  });
});
