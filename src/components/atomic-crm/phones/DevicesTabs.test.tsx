import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { I18nContextProvider } from "ra-core";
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
    <I18nContextProvider value={provider}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/devices"
            element={<DevicesPage api={phonesApi([phone])} icsApi={icsApi} />}
          />
          <Route path={IcsFeedPage.path} element={<IcsFeedPage />} />
        </Routes>
      </MemoryRouter>
    </I18nContextProvider>,
  );

describe("devices screen tabs", () => {
  it("offers the four sections and shows the content of each one", async () => {
    const screen = await renderAt("/devices");
    await expect.element(page.getByRole("tab")).toHaveLength(4);

    await expect.element(screen.getByText("iPhone and iPad")).toBeVisible();

    await page.getByRole("tab", { name: "App passwords" }).click();
    await expect
      .element(screen.getByText("Active app passwords"))
      .toBeVisible();

    await page.getByRole("tab", { name: "Connected devices" }).click();
    await expect.element(screen.getByText("Authorized")).toBeVisible();

    await page.getByRole("tab", { name: "Calendar subscription" }).click();
    await expect.element(screen.getByText("No active link.")).toBeVisible();
  });

  it("lists each active app password as an authorized device", async () => {
    const screen = await renderAt("/devices?tab=connected");
    await expect.element(screen.getByText("Marie's iPhone")).toBeVisible();
    await expect.element(screen.getByText("Authorized")).toBeVisible();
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
    await page.getByLabelText("Device name").fill("Tablet");
    await page.getByRole("button", { name: "Create app password" }).click();
    await expect.element(screen.getByText("secret-9-abc")).toBeVisible();

    await page.getByRole("tab", { name: "Connected devices" }).click();
    await page.getByRole("tab", { name: "App passwords" }).click();

    await expect
      .element(screen.getByText("secret-9-abc"))
      .not.toBeInTheDocument();
  });

  it("draws one focus outline only, on the focused field", async () => {
    await renderAt("/devices?tab=passwords");
    const field = page.getByLabelText("Device name");
    await field.click();

    const outlined = [...document.querySelectorAll("*")].filter((el) => {
      const style = getComputedStyle(el);
      return (
        style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0
      );
    });
    expect(outlined).toHaveLength(1);
    expect(outlined[0]).toBe(document.getElementById("device-name"));
  });

  it("is written in French with the formal register", async () => {
    await i18nProvider.changeLocale("fr");
    try {
      const screen = await renderAt("/devices", i18nProvider);
      await expect
        .element(screen.getByRole("heading", { name: "Appareils" }))
        .toBeVisible();
      await expect
        .element(page.getByRole("tab", { name: "Appareils connectés" }))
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
