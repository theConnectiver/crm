import { useState } from "react";
import { render } from "vitest-browser-react";
import { userEvent } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";

import { buildCompany, StoryWrapper } from "@/test/StoryWrapper";
import { CompanyList } from "./CompanyList";

const companies = [
  buildCompany({ id: 1, name: "Acme", sector: "other" }),
  buildCompany({ id: 2, name: "Globex", sector: "other" }),
];

const Page = () => {
  const [mount, setMount] = useState(0);
  return (
    <StoryWrapper data={{ companies }}>
      <button onClick={() => setMount(mount + 1)}>remount list</button>
      <div style={{ width: 1600 }}>
        <ResourceContextProvider value="companies">
          <CompanyList key={mount} />
        </ResourceContextProvider>
      </div>
    </StoryWrapper>
  );
};

describe("company list column resize", () => {
  const widthOf = (edge: { element: () => Element }) =>
    (edge.element().closest("th") as HTMLElement).getBoundingClientRect().width;

  it("widens a column with the arrow keys, keeps it after a remount and restores the automatic width on double click", async () => {
    // Arrange
    const screen = await render(<Page />);
    const edge = screen
      .getByRole("separator", { name: /Resize column/ })
      .first();
    await expect.element(edge).toBeInTheDocument();
    const before = widthOf(edge);

    // Act: widen by keyboard
    (edge.element() as HTMLElement).focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");

    // Assert
    await expect.poll(() => widthOf(edge)).toBeGreaterThan(before);
    const widened = widthOf(edge);

    // Act: remount, the choice persists
    await userEvent.click(screen.getByRole("button", { name: "remount list" }));
    const again = screen
      .getByRole("separator", { name: /Resize column/ })
      .first();
    await expect.poll(() => widthOf(again)).toBe(widened);

    // Act: double click restores the automatic width
    await userEvent.dblClick(again);
    await expect.poll(() => widthOf(again)).toBe(before);
  });

  it("starts from the rendered width: the first arrow key adds one step (within the minimum), no jump", async () => {
    const screen = await render(<Page />);
    const edge = screen
      .getByRole("separator", { name: /Resize column/ })
      .first();
    await expect.element(edge).toBeInTheDocument();
    const before = Math.round(widthOf(edge));

    (edge.element() as HTMLElement).focus();
    await userEvent.keyboard("{ArrowRight}");

    await expect
      .poll(() => Math.round(widthOf(edge)))
      .toBe(Math.max(96, before + 16));
  });

  it("never shrinks a column under the minimum width", async () => {
    const screen = await render(<Page />);
    const edge = screen
      .getByRole("separator", { name: /Resize column/ })
      .first();
    await expect.element(edge).toBeInTheDocument();
    (edge.element() as HTMLElement).focus();

    for (let i = 0; i < 40; i++) await userEvent.keyboard("{ArrowLeft}");

    await expect.poll(() => widthOf(edge)).toBeGreaterThanOrEqual(96);
  });
});
