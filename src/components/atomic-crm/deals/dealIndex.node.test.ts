import { QueryClient } from "@tanstack/react-query";
import type { DataProvider } from "ra-core";
import { describe, expect, it } from "vitest";

import {
  compactStageIndexes,
  enqueueStageTask,
  enqueueStageTasks,
  moveDeal,
} from "./dealIndex";

type Row = { id: number; stage: string; index: number; archived_at?: string };

const pause = () => new Promise((resolve) => setTimeout(resolve, 2));

// An in-memory deals table behind the two data provider calls the index code
// uses. Each call waits a little, so tasks that are not serialized interleave.
const makeStore = (rows: Row[], failUpdateOf?: number) => {
  const table = new Map(rows.map((r) => [r.id, { ...r }]));
  const inStage = (stage: string) =>
    [...table.values()]
      .filter((r) => r.stage === stage && !r.archived_at)
      .sort((a, b) => a.index - b.index || a.id - b.id);
  const dataProvider = {
    getList: async (
      _resource: string,
      params: { filter: { stage: string } },
    ) => {
      const data = inStage(params.filter.stage).map((r) => ({ ...r }));
      await pause();
      return { data, total: data.length };
    },
    update: async (
      _resource: string,
      params: { id: number; data: Partial<Row> },
    ) => {
      await pause();
      if (params.id === failUpdateOf) throw new Error("update failed");
      const row = table.get(params.id)!;
      Object.assign(row, params.data);
      return { data: { ...row } };
    },
  } as unknown as Pick<DataProvider, "getList" | "update">;
  return {
    dataProvider,
    queryClient: new QueryClient(),
    insert: (row: Row) => void table.set(row.id, { ...row }),
    remove: (id: number) => void table.delete(id),
    order: (stage: string) => inStage(stage).map((r) => r.id),
    indexes: (stage: string) => inStage(stage).map((r) => r.index),
  };
};

const lead = (...ids: number[]): Row[] =>
  ids.map((id, index) => ({ id, stage: "lead", index }));
const signed = (...ids: number[]): Row[] =>
  ids.map((id, index) => ({ id, stage: "signed", index }));

describe("enqueueStageTask", () => {
  it("runs the tasks of one stage one after the other, even after a failure", async () => {
    // Arrange
    const log: string[] = [];
    const run = (name: string, fail = false) =>
      enqueueStageTask("serial", async () => {
        log.push(`${name}:start`);
        await pause();
        log.push(`${name}:end`);
        if (fail) throw new Error(name);
      });

    // Act
    const results = await Promise.allSettled([run("a", true), run("b")]);

    // Assert
    expect(log).toEqual(["a:start", "a:end", "b:start", "b:end"]);
    expect(results.map((r) => r.status)).toEqual(["rejected", "fulfilled"]);
  });

  it("lets the tasks of different stages overlap", async () => {
    // Arrange
    let startB!: () => void;
    const bStarted = new Promise<void>((resolve) => {
      startB = resolve;
    });

    // Act: A only ends once B has started, so serializing them would hang.
    const a = enqueueStageTask("overlap-a", async () => {
      await bStarted;
      return "a";
    });
    const b = enqueueStageTask("overlap-b", async () => {
      startB();
      return "b";
    });

    // Assert
    await expect(Promise.all([a, b])).resolves.toEqual(["a", "b"]);
  });
});

describe("enqueueStageTasks", () => {
  it("never runs two tasks on a shared stage together, whatever the order they list the stages in", async () => {
    // Arrange
    let running = 0;
    let overlapped = false;
    const task = async () => {
      running += 1;
      overlapped ||= running > 1;
      await pause();
      running -= 1;
    };

    // Act
    await Promise.all([
      enqueueStageTasks(["pair-a", "pair-b"], task),
      enqueueStageTasks(["pair-b", "pair-a"], task),
      enqueueStageTasks(["pair-a"], task),
    ]);

    // Assert
    expect(overlapped).toBe(false);
  });
});

describe("moveDeal", () => {
  it("moves a card up inside its stage and leaves the stage dense", async () => {
    const store = makeStore(lead(1, 2, 3));

    await moveDeal(store.dataProvider, store.queryClient, {
      dealId: 3,
      fromStage: "lead",
      toStage: "lead",
      beforeId: 1,
    });

    expect(store.order("lead")).toEqual([3, 1, 2]);
    expect(store.indexes("lead")).toEqual([0, 1, 2]);
  });

  it("moves a card to the end of its stage when no card follows it", async () => {
    const store = makeStore(lead(1, 2, 3));

    await moveDeal(store.dataProvider, store.queryClient, {
      dealId: 1,
      fromStage: "lead",
      toStage: "lead",
    });

    expect(store.order("lead")).toEqual([2, 3, 1]);
    expect(store.indexes("lead")).toEqual([0, 1, 2]);
  });

  it("moves a card to another stage and leaves both stages dense", async () => {
    const store = makeStore([...lead(1, 2, 3), ...signed(4, 5)]);

    await moveDeal(store.dataProvider, store.queryClient, {
      dealId: 2,
      fromStage: "lead",
      toStage: "signed",
      beforeId: 5,
    });

    expect(store.order("lead")).toEqual([1, 3]);
    expect(store.indexes("lead")).toEqual([0, 1]);
    expect(store.order("signed")).toEqual([4, 2, 5]);
    expect(store.indexes("signed")).toEqual([0, 1, 2]);
  });

  it("ends dense with the new deal first when a drag and a create hit one stage together, in either order", async () => {
    for (const dragFirst of [true, false]) {
      // Arrange: deal 4 is saved at index 0, as the create form does.
      const store = makeStore(lead(1, 2, 3));
      store.insert({ id: 4, stage: "lead", index: 0 });
      const drag = () =>
        moveDeal(store.dataProvider, store.queryClient, {
          dealId: 3,
          fromStage: "lead",
          toStage: "lead",
          beforeId: 1,
        });
      const reindex = () =>
        enqueueStageTask("lead", () =>
          compactStageIndexes(store.dataProvider, store.queryClient, "lead", 4),
        );

      // Act
      await Promise.all(dragFirst ? [drag(), reindex()] : [reindex(), drag()]);

      // Assert
      expect(store.indexes("lead")).toEqual([0, 1, 2, 3]);
      expect(store.order("lead")).toEqual([4, 3, 1, 2]);
    }
  });

  it("ends dense when two drags and the undo of a mail drop hit one stage together", async () => {
    // Arrange
    const store = makeStore(lead(1, 2, 3, 4));

    // Act: deal 4 is deleted by the undo, then the stage is compacted.
    await Promise.all([
      moveDeal(store.dataProvider, store.queryClient, {
        dealId: 1,
        fromStage: "lead",
        toStage: "lead",
      }),
      enqueueStageTask("lead", async () => {
        store.remove(4);
        await compactStageIndexes(
          store.dataProvider,
          store.queryClient,
          "lead",
        );
      }),
      moveDeal(store.dataProvider, store.queryClient, {
        dealId: 3,
        fromStage: "lead",
        toStage: "lead",
        beforeId: 2,
      }),
    ]);

    // Assert
    expect(store.indexes("lead")).toEqual([0, 1, 2]);
    expect([...store.order("lead")].sort()).toEqual([1, 2, 3]);
  });

  it("ends dense in both stages when a drag between two stages meets a create in the destination", async () => {
    // Arrange
    const store = makeStore([...lead(1, 2), ...signed(4, 5)]);
    store.insert({ id: 6, stage: "signed", index: 0 });

    // Act
    await Promise.all([
      moveDeal(store.dataProvider, store.queryClient, {
        dealId: 1,
        fromStage: "lead",
        toStage: "signed",
        beforeId: 5,
      }),
      enqueueStageTask("signed", () =>
        compactStageIndexes(store.dataProvider, store.queryClient, "signed", 6),
      ),
    ]);

    // Assert
    expect(store.order("lead")).toEqual([2]);
    expect(store.indexes("lead")).toEqual([0]);
    expect(store.indexes("signed")).toEqual([0, 1, 2, 3]);
    expect([...store.order("signed")].sort()).toEqual([1, 4, 5, 6]);
  });

  it("refuses a card that is no longer in the stage and leaves the stage untouched", async () => {
    const store = makeStore(lead(1, 2, 3));

    await expect(
      moveDeal(store.dataProvider, store.queryClient, {
        dealId: 99,
        fromStage: "lead",
        toStage: "lead",
      }),
    ).rejects.toThrow("not in stage");

    expect(store.order("lead")).toEqual([1, 2, 3]);
    expect(store.indexes("lead")).toEqual([0, 1, 2]);
  });

  it("repairs both stages and rethrows when a write fails", async () => {
    // Arrange: the update of deal 2 fails.
    const store = makeStore([...lead(1, 2, 3), ...signed(4, 5)], 2);

    // Act
    const result = moveDeal(store.dataProvider, store.queryClient, {
      dealId: 2,
      fromStage: "lead",
      toStage: "signed",
      beforeId: 4,
    });

    // Assert: the error reaches the caller, no stage has a hole.
    await expect(result).rejects.toThrow("update failed");
    expect(store.indexes("lead")).toEqual([0, 1, 2]);
    expect(store.indexes("signed")).toEqual([0, 1]);
  });
});

describe("compactStageIndexes on a stage longer than one API page", () => {
  it("reads every page of the stage, so the deal past the first 1000 is compacted too", async () => {
    // Arrange: 1001 deals, indexes shifted by one (a hole at 0), 1000 per page.
    const rows = Array.from({ length: 1001 }, (_, i) => ({
      id: i + 1,
      stage: "lead",
      index: i + 1,
    }));
    const updated: number[] = [];
    const dataProvider = {
      getList: async (
        _r: string,
        params: { pagination: { page: number; perPage: number } },
      ) => {
        const { page, perPage } = params.pagination;
        return {
          data: rows.slice((page - 1) * perPage, page * perPage),
          total: rows.length,
        };
      },
      update: async (_r: string, params: { id: number }) => {
        updated.push(params.id);
        return { data: {} };
      },
    } as unknown as Pick<DataProvider, "getList" | "update">;

    // Act
    await compactStageIndexes(dataProvider, new QueryClient(), "lead");

    // Assert
    expect(updated).toHaveLength(1001);
    expect(updated).toContain(1001);
  });
});
