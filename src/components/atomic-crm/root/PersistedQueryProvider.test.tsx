import { beforeEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { useQuery } from "@tanstack/react-query";
import { PersistedQueryProvider } from "./PersistedQueryProvider";
import { createPersistedQueryClient } from "./createPersistedQueryClient";

const List = () => {
  const { data } = useQuery({
    queryKey: ["companies", "list"],
    queryFn: async () => "fresh name",
  });
  return <p>{data}</p>;
};

// Saves a successful query the way the persister does on a previous visit.
const seedStorage = () => {
  const seeder = createPersistedQueryClient();
  seeder.setQueryData(["companies", "list"], "stale name");
  const query = seeder
    .getQueryCache()
    .find({ queryKey: ["companies", "list"] })!;
  localStorage.setItem(
    "REACT_QUERY_OFFLINE_CACHE",
    JSON.stringify({
      timestamp: Date.now(),
      buster: "",
      clientState: {
        mutations: [],
        queries: [
          {
            queryKey: query.queryKey,
            queryHash: query.queryHash,
            state: query.state,
          },
        ],
      },
    }),
  );
};

describe("PersistedQueryProvider", () => {
  beforeEach(() => localStorage.clear());

  it("shows fresh data after restoring the saved copy on reload", async () => {
    seedStorage();
    const client = createPersistedQueryClient();

    const screen = await render(
      <PersistedQueryProvider client={client}>
        <List />
      </PersistedQueryProvider>,
    );

    await expect.element(screen.getByText("fresh name")).toBeVisible();
  });
});
