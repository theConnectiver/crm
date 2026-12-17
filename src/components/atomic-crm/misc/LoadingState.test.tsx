import { I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { LoadingState } from "./LoadingState";

const wrap = (node: React.ReactNode) => (
  <I18nContextProvider value={i18nProvider}>{node}</I18nContextProvider>
);

const skeleton = () =>
  document.querySelector('[data-slot="loading-state"] [data-slot="skeleton"]');

describe("LoadingState", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    vi.useRealTimers();
    await i18nProvider.changeLocale("en");
  });

  it("shows no skeleton before 150 ms, then a skeleton of the reserved height", async () => {
    // Arrange
    vi.useFakeTimers();
    const screen = await render(wrap(<LoadingState height={240} />));
    const root = screen.container.querySelector<HTMLElement>(
      '[data-slot="loading-state"]',
    )!;

    // Act: not yet 150 ms.
    vi.advanceTimersByTime(149);

    // Assert
    expect(root.style.height).toBe("240px");
    expect(skeleton()).toBeNull();

    // Act: the threshold is crossed.
    vi.advanceTimersByTime(1);

    // Assert
    expect(skeleton()).not.toBeNull();
    expect(root.getBoundingClientRect().height).toBe(240);
  });

  it("announces the wait in French without taking the focus", async () => {
    // Arrange
    vi.useFakeTimers();

    // Act
    const screen = await render(wrap(<LoadingState height={120} />));

    // Assert
    await expect
      .element(screen.getByText("Chargement en cours"))
      .toBeInTheDocument();
    expect((document.activeElement as HTMLElement | null)?.tagName).not.toBe(
      "DIV",
    );
    expect(screen.container.querySelector('[role="status"]')).not.toBeNull();
    expect(
      screen.container
        .querySelector('[role="status"]')!
        .getAttribute("aria-busy"),
    ).toBe("true");
  });

  it("does not paint a skeleton when unmounted before the delay", async () => {
    // Arrange
    vi.useFakeTimers();
    const screen = await render(wrap(<LoadingState height={80} />));

    // Act
    await screen.unmount();
    vi.advanceTimersByTime(150);

    // Assert
    expect(document.querySelector('[data-slot="skeleton"]')).toBeNull();
  });

  it("accepts a CSS length as the reserved size", async () => {
    // Arrange / Act
    const screen = await render(wrap(<LoadingState height="12rem" />));

    // Assert
    const root = screen.container.querySelector<HTMLElement>(
      '[data-slot="loading-state"]',
    )!;
    expect(root.style.height).toBe("12rem");
    expect(getComputedStyle(root).height).toBe("192px");
  });
});
