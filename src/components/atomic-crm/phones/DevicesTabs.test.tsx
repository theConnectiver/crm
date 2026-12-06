import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { CoreAdminContext } from "ra-core";
import { MemoryRouter, Route, Routes } from "react-router";

import { IcsFeedPage } from "../calendar/ics/IcsFeedPage";
import type { IcsFeedApi } from "../calendar/ics/icsFeedApi";
import {
  i18nProvider,
  testI18nProvider,
} from "../providers/commons/i18nProvider";
import { DevicesPage } from "./DevicesPage";
import type { Device, PhonesApi } from "./phonesApi";

const phone: Device = {
  id: "p1",
  description: "Marie's iPhone",
  createdAt: "2026-11-30T10:00:00Z",
  expiresAt: null,
};

const phonesApi = (initial: Device[] = []): PhonesApi => ({
  account: async () => ({ accountId: "acc-a", email: "alice@example.test" }),
  list: async () => initial,
  create: async (_account, description) => ({
    id: "p9",
    description,
    createdAt: "2026-11-30T10:00:00Z",
    expiresAt: null,
    secret: "secret-9-abc",
  }),
  revoke: async () => {},
});

const icsApi: IcsFeedApi = {
  account: async () => ({ accountId: "acc-a" }),
  status: async () => ({ active: false, createdAt: null, lastUsedAt: null }),
  create: async () => ({
    path: "/api/feeds/ics/x/calendar.ics",
    createdAt: "",
  }),
  revoke: async () => {},
};

const renderAt = (entry: string, provider = testI18nProvider) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <CoreAdminContext i18nProvider={provider}>
        <Routes>
          <Route
            path="/devices"
            element={<DevicesPage api={phonesApi([phone])} icsApi={icsApi} />}
          />
          <Route path={IcsFeedPage.path} element={<IcsFeedPage />} />
        </Routes>
      </CoreAdminContext>
    </MemoryRouter>,
  );

describe("devices screen tabs", () => {
  it("offers the three sections and shows the content of each one", async () => {
    const screen = await renderAt("/devices");
    await expect.element(page.getByRole("tab")).toHaveLength(3);

    await expect.element(screen.getByText("iPhone and iPad")).toBeVisible();

    await page.getByRole("tab", { name: "App passwords" }).click();
    await expect
      .element(screen.getByText("Active app passwords"))
      .toBeVisible();

    await page.getByRole("tab", { name: "Calendar subscription" }).click();
    await expect.element(screen.getByText("No active link.")).toBeVisible();
  });

  it("lists each active app password in the app passwords tab", async () => {
    const screen = await renderAt("/devices?tab=passwords");
    await expect
      .element(screen.getByText("Active app passwords"))
      .toBeVisible();
    await expect.element(screen.getByText("Marie's iPhone")).toBeVisible();
  });

  it("opens the calendar subscription tab from the address", async () => {
    await renderAt("/devices?tab=ics");
    await expect
      .element(page.getByRole("tab", { name: "Calendar subscription" }))
      .toHaveAttribute("aria-selected", "true");
  });

  it("forwards the old /calendar-feed address to the calendar subscription tab", async () => {
    const screen = await renderAt("/calendar-feed");
    await expect
      .element(page.getByRole("tab", { name: "Calendar subscription" }))
      .toHaveAttribute("aria-selected", "true");
    await expect.element(screen.getByText("No active link.")).toBeVisible();
  });

  it("drops the app password secret when the person leaves the tab", async () => {
    const screen = await renderAt("/devices?tab=passwords");
    await page.getByRole("button", { name: "Create app password" }).click();
    await page.getByLabelText("Device name").fill("Tablet");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect.element(screen.getByText("secret-9-abc")).toBeVisible();

    await page.getByRole("tab", { name: "Calendar subscription" }).click();
    await page.getByRole("tab", { name: "App passwords" }).click();

    await expect
      .element(screen.getByText("secret-9-abc"))
      .not.toBeInTheDocument();
  });

  it("draws one focus outline only, on the focused field of the sheet", async () => {
    await renderAt("/devices?tab=passwords");
    await page.getByRole("button", { name: "Create app password" }).click();
    const field = page.getByLabelText("Device name");
    await field.click();

    const sheet = document.querySelector('[data-slot="drawer-popup"]');
    const outlined = [...(sheet?.querySelectorAll("*") ?? [])].filter((el) => {
      const style = getComputedStyle(el);
      return (
        style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0
      );
    });
    expect(outlined).toHaveLength(1);
    expect(outlined[0]).toBe(
      document
        .getElementById("device-name")
        ?.closest('[data-slot="input-field"]'),
    );
  });

  it("is written in French with the formal register", async () => {
    await i18nProvider.changeLocale("fr");
    try {
      const screen = await renderAt("/devices", i18nProvider);
      await expect
        .element(screen.getByRole("heading", { name: "Appareils" }))
        .toBeVisible();
      await expect
        .element(page.getByRole("tab", { name: "Abonnement à l'agenda" }))
        .toBeVisible();
      await page
        .getByRole("tab", { name: "Mots de passe d'application" })
        .click();
      await expect
        .element(screen.getByText("Mots de passe actifs"))
        .toBeVisible();
    } finally {
      await i18nProvider.changeLocale("en");
    }
  });
});
