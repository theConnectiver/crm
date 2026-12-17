import { render } from "vitest-browser-react";

import { ClosingDate } from "./DealShow.stories";

describe("DealShow", () => {
  it("flags a past closing date", async () => {
    const screen = await render(
      <ClosingDate expectedClosingDate="2020-01-15" />,
    );

    await expect
      .element(screen.getByRole("heading", { name: "Acme deal" }))
      .toBeVisible();
    await expect.element(screen.getByText("Jan 15, 2020")).toBeVisible();
    await expect.element(screen.getByText("Past")).toBeVisible();
  });

  it("shows an out-of-range closing date as invalid instead of crashing", async () => {
    const screen = await render(
      <ClosingDate expectedClosingDate="20250-12-31" />,
    );

    await expect.element(screen.getByText("Invalid date")).toBeVisible();
    await expect.element(screen.getByText("Past")).not.toBeInTheDocument();
  });

  it("says when a deal has no closing date", async () => {
    const screen = await render(<ClosingDate expectedClosingDate={null} />);

    await expect.element(screen.getByText("No closing date")).toBeVisible();
    await expect.element(screen.getByText("Past")).not.toBeInTheDocument();
  });

  it("shows a full ISO date-time closing date as a date, never as invalid", async () => {
    const screen = await render(
      <ClosingDate expectedClosingDate="2020-01-15T00:00:00.000Z" />,
    );

    await expect.element(screen.getByText("Jan 15, 2020")).toBeVisible();
    await expect.element(screen.getByText("Past")).toBeVisible();
    await expect
      .element(screen.getByText("Invalid date"))
      .not.toBeInTheDocument();
  });

  it("opens with the dialog focused: no link or icon holds the focus and no tooltip is open", async () => {
    await render(<ClosingDate expectedClosingDate="2030-03-05" />);

    await expect
      .poll(() => document.activeElement?.getAttribute("data-slot"))
      .toBe("dialog-content");
    expect(document.querySelector("[data-slot=tooltip-content]")).toBeNull();
  });
});
