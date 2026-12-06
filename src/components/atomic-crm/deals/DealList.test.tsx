import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { OwnerFilter, OwnerFilterAsMember } from "./DealList.stories";

describe("DealList", () => {
  beforeAll(() => {
    page.viewport(1600, 900);
  });

  it("lets a user filter the board by owner with a chip and clear the filter by pressing it again", async () => {
    // Arrange
    const screen = await render(<OwnerFilter />);
    await expect.element(screen.getByText("Jane deal")).toBeVisible();
    await expect.element(screen.getByText("Marie deal")).toBeVisible();
    const marie = page.getByRole("button", { name: "Marie", exact: true });

    // Act
    await marie.click();

    // Assert
    await expect.element(screen.getByText("Jane deal")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Marie deal")).toBeVisible();
    await expect.element(marie).toHaveAttribute("aria-pressed", "true");

    await marie.click();

    await expect.element(screen.getByText("Jane deal")).toBeVisible();
    await expect.element(screen.getByText("Marie deal")).toBeVisible();
    await expect.element(marie).toHaveAttribute("aria-pressed", "false");
  });

  it("gives a member a Me chip that keeps only their own deals, in place of the retired only-mine switch", async () => {
    // Arrange
    const screen = await render(<OwnerFilterAsMember />);
    await expect.element(screen.getByText("Jane deal")).toBeVisible();

    // Act
    await page.getByRole("button", { name: "Me", exact: true }).click();

    // Assert
    await expect.element(screen.getByText("Jane deal")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Marie deal")).toBeVisible();
    await expect
      .element(screen.getByText("Only deals I manage"))
      .not.toBeInTheDocument();
  });
});
