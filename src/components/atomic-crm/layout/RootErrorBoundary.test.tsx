import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { RootErrorBoundary } from "./RootErrorBoundary";

const Broken = (): never => {
  throw new Error("shell exploded");
};

describe("RootErrorBoundary", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows a readable message and a working retry button without any provider", async () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("fr-FR");
    const onReload = vi.fn();

    await render(
      <RootErrorBoundary onReload={onReload}>
        <Broken />
      </RootErrorBoundary>,
    );

    await expect.element(page.getByRole("alert")).toBeVisible();
    await expect
      .element(page.getByRole("heading", { level: 2 }))
      .toHaveTextContent("L'application a rencontré un problème");
    expect(document.body.textContent).not.toContain("crm.errors");
    await page.getByRole("button", { name: "Réessayer" }).click();
    expect(onReload).toHaveBeenCalledOnce();
  });

  it("falls back to English when the browser language is not French", async () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("de-DE");

    await render(
      <RootErrorBoundary>
        <Broken />
      </RootErrorBoundary>,
    );

    await expect
      .element(page.getByRole("button", { name: "Try again" }))
      .toBeVisible();
  });

  it("moves focus to the error title so it does not drop to the page body", async () => {
    await render(
      <RootErrorBoundary>
        <Broken />
      </RootErrorBoundary>,
    );

    await expect.element(page.getByRole("heading", { level: 2 })).toHaveFocus();
  });
});
