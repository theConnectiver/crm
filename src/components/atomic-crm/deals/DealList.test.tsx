import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import { OwnerFilter, OwnerFilterAsMember } from "./DealList.stories";

describe("DealList", () => {
  beforeAll(() => {
    page.viewport(1600, 900);
  });

  it("lets a user filter the board by owner and clear the filter", async () => {
    const screen = await render(<OwnerFilter />);

    await expect.element(screen.getByText("Jane deal")).toBeVisible();
    await expect.element(screen.getByText("Marie deal")).toBeVisible();

    await page.getByText("Filters").click();
    await page.getByRole("combobox", { name: "Owner" }).click();
    await page.getByRole("option", { name: "marie@example.test" }).click();

    await expect.element(screen.getByText("Jane deal")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Marie deal")).toBeVisible();

    const clearButton = page.getByRole("button", { name: "Clear value" });
    await clearButton.element().focus();
    await userEvent.keyboard("{Enter}");

    await expect.element(screen.getByText("Jane deal")).toBeVisible();
    await expect.element(screen.getByText("Marie deal")).toBeVisible();
  });

  it("gives a member the same owner filter, in place of the retired only-mine switch", async () => {
    const screen = await render(<OwnerFilterAsMember />);
    await expect.element(screen.getByText("Jane deal")).toBeVisible();

    await page.getByText("Filters").click();
    await page.getByRole("combobox", { name: "Owner" }).click();
    await page.getByRole("option", { name: "marie@example.test" }).click();

    await expect.element(screen.getByText("Jane deal")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Marie deal")).toBeVisible();
    await expect
      .element(screen.getByText("Only deals I manage"))
      .not.toBeInTheDocument();
  });
});
