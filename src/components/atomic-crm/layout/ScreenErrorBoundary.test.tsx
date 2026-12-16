import { Suspense, lazy } from "react";
import { I18nContextProvider } from "ra-core";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { ScreenErrorBoundary } from "./ScreenErrorBoundary";

let shouldThrow = true;
const Broken = () => {
  if (shouldThrow) throw new Error("boom in screen");
  return <p>Écran rétabli</p>;
};

// A tiny shell: navigation outside the boundary, the screen inside it.
const Shell = ({ children }: { children: React.ReactNode }) => (
  <I18nContextProvider value={i18nProvider}>
    <MemoryRouter initialEntries={["/broken"]}>
      <nav aria-label="Navigation">
        <Link to="/broken">Cassé</Link>
        <Link to="/ok">Sain</Link>
      </nav>
      <ScreenErrorBoundary>
        <Routes>
          <Route path="/broken" element={children} />
          <Route path="/ok" element={<p>Écran sain</p>} />
        </Routes>
      </ScreenErrorBoundary>
    </MemoryRouter>
  </I18nContextProvider>
);

describe("ScreenErrorBoundary", () => {
  beforeEach(async () => {
    shouldThrow = true;
    await i18nProvider.changeLocale("fr");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await i18nProvider.changeLocale("en");
  });

  it("shows the error state and keeps the navigation usable when a screen throws", async () => {
    await render(
      <Shell>
        <Broken />
      </Shell>,
    );

    await expect
      .element(page.getByText("Cet écran a rencontré un problème"))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Réessayer" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Sain" }))
      .toBeVisible();
    expect(console.error).toHaveBeenCalledWith(
      "Screen error on /broken",
      expect.any(Error),
      expect.anything(),
    );
  });

  it("renders the screen again when Réessayer is pressed after the cause is gone", async () => {
    await render(
      <Shell>
        <Broken />
      </Shell>,
    );
    await expect
      .element(page.getByRole("button", { name: "Réessayer" }))
      .toBeVisible();

    shouldThrow = false;
    await page.getByRole("button", { name: "Réessayer" }).click();

    await expect.element(page.getByText("Écran rétabli")).toBeVisible();
  });

  it("resets when the person navigates to another screen", async () => {
    await render(
      <Shell>
        <Broken />
      </Shell>,
    );
    await expect
      .element(page.getByText("Cet écran a rencontré un problème"))
      .toBeVisible();

    await page.getByRole("link", { name: "Sain" }).click();

    await expect.element(page.getByText("Écran sain")).toBeVisible();
    await expect
      .element(page.getByText("Cet écran a rencontré un problème"))
      .not.toBeInTheDocument();
  });

  it("moves focus to the error title so the person lands on the failure", async () => {
    await render(
      <Shell>
        <Broken />
      </Shell>,
    );
    await expect
      .element(page.getByText("Cet écran a rencontré un problème"))
      .toBeVisible();

    expect(document.activeElement?.tagName).toBe("H2");
    expect(document.activeElement?.textContent).toBe(
      "Cet écran a rencontré un problème",
    );
  });

  it("offers a collapsed technical detail of the error", async () => {
    await render(
      <Shell>
        <Broken />
      </Shell>,
    );
    await expect.element(page.getByText("Détails techniques")).toBeVisible();
    expect(document.querySelector("details")?.open).toBe(false);
  });
});

describe("ScreenErrorBoundary with a failed chunk", () => {
  beforeEach(async () => {
    sessionStorage.clear();
    await i18nProvider.changeLocale("fr");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    await i18nProvider.changeLocale("en");
  });

  const FailingChunk = lazy(() =>
    Promise.reject(
      new TypeError("Failed to fetch dynamically imported module: /a.js"),
    ),
  );

  it("shows the chunk error state with Réessayer once the one automatic reload was spent", async () => {
    // An automatic reload just happened: the guard window is still open.
    sessionStorage.setItem("chunk-reload", String(Date.now()));
    await render(
      <Shell>
        <Suspense fallback={null}>
          <FailingChunk />
        </Suspense>
      </Shell>,
    );

    await expect
      .element(page.getByText("Cet écran n'a pas pu se charger"))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Réessayer" }))
      .toBeVisible();
  });
});
