import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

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
    await page.getByRole("button", { name: "marie@example.test" }).click();

    await expect.element(screen.getByText("Jane deal")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Marie deal")).toBeVisible();

    await page.getByRole("button", { name: "marie@example.test" }).click();

    await expect.element(screen.getByText("Jane deal")).toBeVisible();
    await expect.element(screen.getByText("Marie deal")).toBeVisible();
  });

  it("gives a member a Me shortcut to the deals they own", async () => {
    const screen = await render(<OwnerFilterAsMember />);
    await expect.element(screen.getByText("Jane deal")).toBeVisible();

    await page.getByText("Filters").click();
    await page.getByRole("button", { name: "Me" }).click();

    await expect.element(screen.getByText("Jane deal")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Marie deal")).toBeVisible();
  });
});
