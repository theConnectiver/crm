import { describe, expect, it, vi } from "vitest";
import type { DataProvider } from "ra-core";

import { mergeContacts } from "./mergeContacts";

const mergeWith = async (
  winnerSeen: string | null,
  loserSeen: string | null,
) => {
  const contacts: Record<number, object> = {
    1: { id: 1, last_seen: winnerSeen },
    2: { id: 2, last_seen: loserSeen },
  };
  const update = vi.fn(async (_resource: string, params: any) => ({
    data: params.data,
  }));
  const dataProvider = {
    getOne: vi.fn(async (_r: string, { id }: { id: number }) => ({
      data: contacts[id],
    })),
    getManyReference: vi.fn(async () => ({ data: [] })),
    getList: vi.fn(async () => ({ data: [] })),
    update,
    delete: vi.fn(async () => ({ data: {} })),
  } as unknown as DataProvider;

  await mergeContacts(2, 1, dataProvider);

  return update.mock.calls.find(([resource]) => resource === "contacts")![1]
    .data.last_seen;
};

describe("mergeContacts last_seen", () => {
  it("keeps the loser date when the winner has no activity", async () => {
    expect(await mergeWith(null, "2024-05-01T00:00:00.000Z")).toBe(
      "2024-05-01T00:00:00.000Z",
    );
  });

  it("keeps the winner date when the loser has no activity", async () => {
    expect(await mergeWith("2024-05-01T00:00:00.000Z", null)).toBe(
      "2024-05-01T00:00:00.000Z",
    );
  });

  it("keeps the latest date when both have activity", async () => {
    expect(
      await mergeWith("2024-01-01T00:00:00.000Z", "2024-05-01T00:00:00.000Z"),
    ).toBe("2024-05-01T00:00:00.000Z");
  });

  it("stays null when neither has activity", async () => {
    expect(await mergeWith(null, null)).toBeNull();
  });
});
