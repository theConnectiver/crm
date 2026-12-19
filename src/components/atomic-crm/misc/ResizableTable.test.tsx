import { useState } from "react";
import { render } from "vitest-browser-react";
import { userEvent } from "vitest/browser";

import { StoryWrapper } from "@/test/StoryWrapper";
import {
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ResizableTable, ResizableTableHead } from "./ResizableTable";

const Page = () => {
  const [mount, setMount] = useState(0);
  return (
    <StoryWrapper>
      <button onClick={() => setMount(mount + 1)}>remount table</button>
      <div style={{ width: 400 }}>
        <ResizableTable key={mount} storeKey="test.resizable.widths">
          <TableHeader>
            <TableRow>
              <ResizableTableHead>Alpha</ResizableTableHead>
              <ResizableTableHead>Beta</ResizableTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>a</TableCell>
              <TableCell>b</TableCell>
            </TableRow>
          </TableBody>
        </ResizableTable>
      </div>
    </StoryWrapper>
  );
};

describe("resizable table", () => {
  const widthOf = (edge: { element: () => Element }) =>
    (edge.element().closest("th") as HTMLElement).getBoundingClientRect().width;

  it("resizes by keyboard, keeps the width after a remount and restores the automatic width on double click", async () => {
    // Arrange
    const screen = await render(<Page />);
    const edge = screen.getByRole("separator", { name: "Resize column Beta" });
    await expect.element(edge).toBeInTheDocument();
    const before = widthOf(edge);

    // Act
    (edge.element() as HTMLElement).focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");

    // Assert
    await expect.poll(() => widthOf(edge)).toBeGreaterThan(before);
    const widened = widthOf(edge);
    await userEvent.click(
      screen.getByRole("button", { name: "remount table" }),
    );
    const again = screen.getByRole("separator", { name: "Resize column Beta" });
    await expect.poll(() => widthOf(again)).toBe(widened);
    await userEvent.dblClick(again);
    await expect.poll(() => Math.abs(widthOf(again) - before)).toBeLessThan(1);
  });

  it("resizes with a pointer drag of the right edge", async () => {
    const screen = await render(<Page />);
    const edge = screen.getByRole("separator", { name: "Resize column Alpha" });
    await expect.element(edge).toBeInTheDocument();
    const before = widthOf(edge);

    await userEvent.dragAndDrop(edge, screen.getByText("Beta"));

    await expect.poll(() => widthOf(edge)).toBeGreaterThan(before);
  });
});
