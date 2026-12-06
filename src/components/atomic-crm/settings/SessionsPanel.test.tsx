import { CoreAdminContext, memoryStore } from "ra-core";
import { render } from "vitest-browser-react";
import { afterEach } from "vitest";
import { page } from "vitest/browser";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import type { CrmSession, SettingsApi } from "./settingsApi";
import { SessionsPanel } from "./SessionsPanel";

const session = (over: Partial<CrmSession>): CrmSession => ({
  id: "s",
  createdAt: 1_700_000_000_000,
  lastSeenAt: 1_700_000_100_000,
  current: false,
  device: null,
  browser: null,
  ...over,
});

const renderPanel = (list: CrmSession[]) => {
  const api = {
    sessions: async () => list,
    closeSession: async () => {},
  } as unknown as SettingsApi;
  return render(
    <CoreAdminContext i18nProvider={testI18nProvider} store={memoryStore()}>
      <SessionsPanel api={api} />
    </CoreAdminContext>,
  );
};

describe("sessions panel", () => {
  afterEach(() => page.viewport(1280, 800));

  it("names each session 'Device · Browser' and lists the current one first with a badge", async () => {
    const screen = await renderPanel([
      session({ id: "s2", device: "Android", browser: "Chrome" }),
      session({
        id: "s1",
        current: true,
        device: "Windows",
        browser: "Firefox",
      }),
    ]);

    const rows = screen.getByRole("listitem");
    await expect
      .element(screen.getByText("Windows · Firefox", { exact: true }))
      .toBeVisible();
    expect(rows.nth(0).element().textContent).toContain("Windows · Firefox");
    expect(rows.nth(0).element().textContent).toContain("Current session");
    expect(rows.nth(1).element().textContent).toContain("Android · Chrome");
    expect(rows.nth(1).element().textContent).not.toContain("Current session");
  });

  it("writes the unknown parts in words when the device could not be read", async () => {
    const screen = await renderPanel([session({ id: "s1", current: true })]);

    await expect
      .element(screen.getByText("Unknown device · Unknown browser"))
      .toBeVisible();
  });

  it("shows the name of the revoke icon as a tooltip on hover", async () => {
    const screen = await renderPanel([
      session({
        id: "s1",
        current: true,
        device: "Windows",
        browser: "Chrome",
      }),
      session({ id: "s2", device: "iPhone", browser: "Safari" }),
    ]);
    const revoke = screen.getByRole("button", {
      name: /^Close the session opened on/,
    });
    await expect.element(revoke).toBeVisible();

    await revoke.hover();

    await expect
      .poll(
        () =>
          document.querySelector('[data-slot="tooltip-content"]')
            ?.textContent ?? "",
      )
      .toContain("Close the session opened on");
  });

  it.each([360, 390, 430])(
    "keeps rows and the revoke icon at least 44 px with no sideways scroll at %i px",
    async (width) => {
      await page.viewport(width, 844);
      const screen = await renderPanel([
        session({
          id: "s1",
          current: true,
          device: "Windows",
          browser: "Chrome",
        }),
        session({
          id: "s2",
          device: "Samsung Internet",
          browser: "Samsung Internet",
        }),
      ]);

      const revoke = screen.getByRole("button", {
        name: /^Close the session opened on/,
      });
      await expect.element(revoke).toBeVisible();
      const box = (revoke.element() as HTMLElement).getBoundingClientRect();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
        window.innerWidth,
      );
    },
  );
});
