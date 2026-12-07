import { describe, expect, it, vi } from "vitest";
import { renderHook } from "vitest-browser-react";

import { useOwnerFirstName } from "./useOwnerFirstName";

const ownerName = vi.hoisted(() => ({ value: "" }));
vi.mock("./useOwnerName", () => ({ useOwnerName: () => ownerName.value }));

describe("useOwnerFirstName", () => {
  it("shows the first name, not the e-mail address", async () => {
    ownerName.value = "camille.martin@exemple.fr";
    const { result } = await renderHook(() => useOwnerFirstName(1));
    expect(result.current).toBe("Camille");
  });

  it("stays empty while loading and keeps the error marker", async () => {
    ownerName.value = "";
    const loading = await renderHook(() => useOwnerFirstName(1));
    expect(loading.result.current).toBe("");
    ownerName.value = "??";
    const failed = await renderHook(() => useOwnerFirstName(1));
    expect(failed.result.current).toBe("??");
  });
});
