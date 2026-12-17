import { I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { LoadingState } from "./LoadingState";

const wrap = (node: React.ReactNode) => (
  <I18nContextProvider value={i18nProvider}>{node}</I18nContextProvider>
);

// Real animation frame: React commits state updates made from timers on a later task.
const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const skeleton = () =>
  document.querySelector('[data-slot="loading-state"] [data-slot="skeleton"]');

describe("LoadingState", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(async () => {
    vi.useRealTimers();
    await i18nProvider.changeLocale("en");
  });

  it("reserves rows times rowHeight and draws one skeleton per row", async () => {
    // Arrange
    const screen = await render(wrap(<LoadingState rows={3} rowHeight={64} />));
    const root = screen.container.querySelector<HTMLElement>(
      '[data-slot="loading-state"]',
    )!;

    // Act
    await vi.advanceTimersByTimeAsync(151);

    // Assert
    await vi.waitFor(() =>
      expect(root.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3),
    );
    expect(root.getBoundingClientRect().height).toBe(192);
  });

  it("shows no skeleton before 150 ms, then one of the reserved height", async () => {
    // Arrange
    const screen = await render(wrap(<LoadingState height={240} />));
    const root = screen.container.querySelector<HTMLElement>(
      '[data-slot="loading-state"]',
    )!;

    // Act: not yet 150 ms.
    await vi.advanceTimersByTimeAsync(149);

    // Assert: let React commit any pending state before reading the DOM.
    await nextFrame();
    expect(root.style.height).toBe("240px");
    expect(skeleton()).toBeNull();

    // Act: the threshold is crossed.
    await vi.advanceTimersByTimeAsync(1);

    // Assert: React commits the state change on a later task, so wait for the DOM.
    await vi.waitFor(() => expect(skeleton()).not.toBeNull());
    expect(root.getBoundingClientRect().height).toBe(240);
  });

  it("announces the wait in French as a live status", async () => {
    // Act
    const screen = await render(wrap(<LoadingState height={120} />));
    const root = screen.container.querySelector<HTMLElement>(
      '[data-slot="loading-state"]',
    )!;

    // Assert
    expect(screen.getByText("Chargement en cours").query()).not.toBeNull();
    expect(root.getAttribute("role")).toBe("status");
    expect(root.getAttribute("aria-busy")).toBe("true");
    expect(root.getAttribute("aria-live")).toBe("polite");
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
