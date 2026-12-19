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

  describe("column resize", () => {
    const WideTable = () => {
      const list = useList({ data: rows });
      return (
        <ListContextProvider value={list}>
          <div style={{ width: 700 }}>
            <DataTable bulkActionButtons={false} storeKey="wide.datatable">
              <DataTable.Col source="title" headerClassName="min-w-[400px]" />
              <DataTable.Col source="id" headerClassName="min-w-[200px]" />
            </DataTable>
          </div>
        </ListContextProvider>
      );
    };
    const renderWide = () =>
      render(
        <StoryWrapper>
          <ResourceContextProvider value="posts">
            <WideTable />
          </ResourceContextProvider>
        </StoryWrapper>,
      );
    const widthOf = (separator: { element: () => Element }) =>
      Math.round(
        (
          separator.element().closest("th") as HTMLElement
        ).getBoundingClientRect().width,
      );

    it("starts from the rendered width without jumping, enforces the minimum and keeps the width", async () => {
      // Arrange
      const screen = await renderWide();
      const edge = screen
        .getByRole("separator", { name: /Resize column/ })
        .first();
      await expect.element(edge).toBeInTheDocument();
      const before = widthOf(edge);
      expect(before).toBeGreaterThan(300);
      await expect
        .element(edge)
        .toHaveAttribute("aria-valuenow", String(before));

      // Act: first arrow key
      (edge.element() as HTMLElement).focus();
      await userEvent.keyboard("{ArrowRight}");

      // Assert: one step from the real width, not from a default
      await expect
        .element(edge)
        .toHaveAttribute("aria-valuenow", String(before + 16));

      // Act: shrink far past the minimum
      for (let i = 0; i < 40; i++) await userEvent.keyboard("{ArrowLeft}");

      // Assert
      await expect.poll(() => widthOf(edge)).toBeGreaterThanOrEqual(96);
      await expect
        .poll(() => Number(edge.element().getAttribute("aria-valuenow")))
        .toBe(96);
    });
  });
});
