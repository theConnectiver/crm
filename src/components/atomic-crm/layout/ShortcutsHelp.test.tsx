import { page, userEvent } from "vitest/browser";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { StoryWrapper } from "@/test/StoryWrapper";
import { ShortcutsHelp } from "./ShortcutsHelp";

describe("ShortcutsHelp when the dialog chunk fails to load", () => {
  it("keeps the app alive, shows the error, and Try again opens the dialog", async () => {
    // Arrange
    vi.spyOn(console, "error").mockImplementation(() => {});
    let failing = true;
    const loadDialog = () =>
      failing
        ? Promise.reject(
            new Error("Failed to fetch dynamically imported module"),
          )
        : import("./ShortcutsHelpDialog");
    await render(
      <StoryWrapper data={{}}>
        <p>Page</p>
        <ShortcutsHelp loadDialog={loadDialog} />
      </StoryWrapper>,
    );

    // Act
    await userEvent.keyboard("?");

    // Assert
    await expect.element(page.getByRole("alert")).toBeVisible();
    await expect.element(page.getByText("Page")).toBeVisible();

    // Act
    failing = false;
    await page.getByRole("button", { name: /Réessayer|Try again/ }).click();

    // Assert
    await expect.element(page.getByRole("switch")).toBeVisible();
  });
});
