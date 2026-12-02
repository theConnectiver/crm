import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { I18nContextProvider } from "ra-core";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import { DevicesPage } from "./DevicesPage";
import type { Device, PhonesApi } from "./phonesApi";

// An in-memory stand-in for the server: the page is tested through what it shows.
const memoryApi = (initial: Device[] = []): PhonesApi => {
  let devices = [...initial];
  let n = 0;
  return {
    account: async () => ({ accountId: "acc-a", email: "alice@example.test" }),
    list: async () => devices,
    create: async (_account, description) => {
      n += 1;
      const device = {
        id: `p${n}`,
        description,
        createdAt: "2026-11-30T10:00:00Z",
        expiresAt: null,
      };
      devices = [...devices, device];
      return { ...device, secret: `secret-${n}-abc` };
    },
    revoke: async (_account, id) => {
      devices = devices.filter((d) => d.id !== id);
    },
  };
};

const renderPage = (api: PhonesApi) =>
  render(
    <I18nContextProvider value={testI18nProvider}>
      <DevicesPage api={api} />
    </I18nContextProvider>,
  );

// The screen opens on the phone guide; the app passwords are one tab away.
const openPasswords = () =>
  page.getByRole("tab", { name: "App passwords" }).click();

describe("devices page", () => {
  it("shows the secret once after creation, then the device in the list with its name and date", async () => {
    const screen = await renderPage(memoryApi());
    await openPasswords();
    await expect.element(screen.getByText("No app password.")).toBeVisible();

    await page.getByLabelText("Device name").fill("Marie's iPhone");
    await page.getByRole("button", { name: "Create app password" }).click();

    await expect.element(screen.getByText("secret-1-abc")).toBeVisible();
    await expect
      .element(screen.getByText("Copy it now: it will not be shown again."))
      .toBeVisible();
    await expect
      .element(screen.getByText("Created on", { exact: false }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Revoke Marie's iPhone" }))
      .toBeVisible();
  });

  it("replaces the secret when another device is created, so an old one is not shown again", async () => {
    const screen = await renderPage(memoryApi());
    await openPasswords();
    for (const name of ["One", "Two"]) {
      await page.getByLabelText("Device name").fill(name);
      await page.getByRole("button", { name: "Create app password" }).click();
      await expect
        .element(screen.getByText("App password for " + name))
        .toBeVisible();
    }
    await expect.element(screen.getByText("secret-2-abc")).toBeVisible();
    await expect
      .element(screen.getByText("secret-1-abc"))
      .not.toBeInTheDocument();
  });

  it("revokes a device with one click and removes it from the list", async () => {
    const screen = await renderPage(
      memoryApi([
        {
          id: "p0",
          description: "Old tablet",
          createdAt: "2026-10-01T08:00:00Z",
          expiresAt: null,
        },
      ]),
    );
    await openPasswords();
    await expect.element(screen.getByText("Old tablet")).toBeVisible();

    await page.getByRole("button", { name: "Revoke Old tablet" }).click();

    await expect
      .element(screen.getByText("Old tablet"))
      .not.toBeInTheDocument();
    await expect.element(screen.getByText("No app password.")).toBeVisible();
  });

  it("does not offer to create a device without a name", async () => {
    await renderPage(memoryApi());
    await openPasswords();
    await expect
      .element(page.getByRole("button", { name: "Create app password" }))
      .toBeDisabled();
  });

  it("shows the right hosts, paths and ports for iPhone and Android", async () => {
    const screen = await renderPage(memoryApi());
    await expect.element(screen.getByText("iPhone and iPad")).toBeVisible();
    await expect
      .element(screen.getByText("Android", { exact: true }))
      .toBeVisible();
    await expect
      .element(screen.getByText(`${window.location.host}/dav/cal`))
      .toBeVisible();
    await expect
      .element(screen.getByText(`${window.location.host}/dav/card`))
      .toBeVisible();
    await expect
      .element(screen.getByText(`https://${window.location.host}`))
      .toBeVisible();
    await expect
      .element(screen.getByText("/.well-known/caldav /.well-known/carddav"))
      .toBeVisible();
    await expect
      .element(screen.getByText("mail.cosmohpi.com:993"))
      .toBeVisible();
    await expect
      .element(screen.getByText("mail.cosmohpi.com:465"))
      .toBeVisible();
    await expect
      .element(screen.getByText("alice@example.test").first())
      .toBeVisible();
  });
  it("tells the user to copy by hand when the clipboard refuses, and keeps the secret visible", async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValue(new Error("denied"));
    try {
      const screen = await renderPage(memoryApi());
      await openPasswords();
      await page.getByLabelText("Device name").fill("Phone");
      await page.getByRole("button", { name: "Create app password" }).click();
      await expect.element(screen.getByText("secret-1-abc")).toBeVisible();

      await page.getByRole("button", { name: "Copy" }).click();

      await expect
        .element(
          screen.getByText(
            "Copy failed. Select the password and copy it by hand.",
          ),
        )
        .toBeVisible();
      await expect.element(screen.getByText("secret-1-abc")).toBeVisible();
    } finally {
      writeText.mockRestore();
    }
  });
});
