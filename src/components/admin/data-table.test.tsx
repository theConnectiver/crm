import { render } from "vitest-browser-react";
import { userEvent } from "vitest/browser";
import { ListContextProvider, ResourceContextProvider, useList } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import { DataTable } from "./data-table";
import { DensityToggle } from "./density-toggle";

const rows = [
  { id: 1, title: "Bravo" },
  { id: 2, title: "Alpha" },
];

const Table = () => {
  const list = useList({ data: rows });
  return (
    <ListContextProvider value={list}>
      <DensityToggle storeKey="posts.datatable" />
      <DataTable bulkActionButtons={false}>
        <DataTable.Col source="title" />
      </DataTable>
    </ListContextProvider>
  );
};

const renderTable = () =>
  render(
    <StoryWrapper>
      <ResourceContextProvider value="posts">
        <Table />
      </ResourceContextProvider>
    </StoryWrapper>,
  );

describe("DataTable", () => {
  it("sorts from the keyboard with Enter and Space and exposes aria-sort", async () => {
    const screen = await renderTable();
    const trigger = screen.getByRole("button", { name: /title/i });
    await expect.element(trigger).toBeInTheDocument();
    (trigger.element() as HTMLElement).focus();

    await userEvent.keyboard("{Enter}");
    const sortOf = () =>
      screen.container.querySelector("thead th[aria-sort]")?.ariaSort;
    await expect.poll(sortOf).toBe("ascending");
    await userEvent.keyboard(" ");
    await expect.poll(sortOf).toBe("descending");
  });

  it("switches to compact rows from the density toggle", async () => {
    const screen = await renderTable();
    const row = () => screen.container.querySelector("tbody tr");
    await expect.poll(() => row()?.className).toContain("h-(--row-h)");

    await screen.getByRole("button", { name: "Compact rows" }).click();
    await expect.poll(() => row()?.className).toContain("h-8");
  });
});
