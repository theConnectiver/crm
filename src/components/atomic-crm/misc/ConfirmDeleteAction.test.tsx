import { I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { testI18nProvider } from "../providers/commons/i18nProvider";
import { ConfirmDeleteAction } from "./ConfirmDeleteAction";

const renderAction = (onConfirm: () => void) =>
  render(
    <I18nContextProvider value={testI18nProvider}>
      <ConfirmDeleteAction label="Delete key abc" onConfirm={onConfirm} />
    </I18nContextProvider>,
  );

describe("ConfirmDeleteAction", () => {
  it("does not delete until the user confirms", async () => {
    const onConfirm = vi.fn();
    await renderAction(onConfirm);
    await page.getByRole("button", { name: "Delete key abc" }).click();
    await expect.element(page.getByRole("dialog")).toBeVisible();
    expect(onConfirm).not.toHaveBeenCalled();
    await page.getByRole("button", { name: "Confirm" }).click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("keeps the item when the user cancels", async () => {
    const onConfirm = vi.fn();
    await renderAction(onConfirm);
    await page.getByRole("button", { name: "Delete key abc" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
