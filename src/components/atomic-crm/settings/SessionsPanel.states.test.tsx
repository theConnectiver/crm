import { CoreAdminContext, memoryStore } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import type { CrmSession, SettingsApi } from "./settingsApi";
import { SessionsPanel } from "./SessionsPanel";

const mount = (sessions: SettingsApi["sessions"]) =>
  render(
    <CoreAdminContext i18nProvider={testI18nProvider} store={memoryStore()}>
      <SessionsPanel api={{ sessions } as unknown as SettingsApi} />
    </CoreAdminContext>,
  );

const loadingRoot = () =>
  document.querySelector<HTMLElement>('[data-slot="loading-state"]');

describe("sessions panel async states", () => {
  it("shows the error and loads the sessions again after Try again", async () => {
    // Arrange
    const current: CrmSession = {
      id: "s1",
      createdAt: 1_700_000_000_000,
      lastSeenAt: 1_700_000_100_000,
      current: true,
      device: "Windows",
      browser: "Firefox",
    };
    let calls = 0;
    await mount(async () => {
      calls += 1;
      if (calls === 1) throw new Error("offline");
      return [current];
    });
    await expect.element(page.getByRole("alert")).toBeVisible();

    // Act
    await page.getByRole("button", { name: "Try again" }).click();

    // Assert
    await expect.element(page.getByText("Windows · Firefox")).toBeVisible();
    expect(calls).toBe(2);
  });

  it("shows no skeleton at first, then one that reserves a session row", async () => {
    // Arrange: a request that never answers
    await mount(() => new Promise<CrmSession[]>(() => {}));

    // Assert: the area is reserved at once, the skeleton comes after 150 ms
    expect(loadingRoot()!.style.height).toBe("64px");
    expect(loadingRoot()!.querySelector('[data-slot="skeleton"]')).toBeNull();
    await expect
      .poll(() => loadingRoot()!.querySelector('[data-slot="skeleton"]'))
      .not.toBeNull();
  });
});
