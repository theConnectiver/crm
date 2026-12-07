import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { CoreAdminContext, HttpError } from "ra-core";
import { MemoryRouter } from "react-router";

import { Notification } from "@/components/admin/notification";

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
    <MemoryRouter>
      <CoreAdminContext i18nProvider={testI18nProvider}>
        <Notification />
        <DevicesPage api={api} />
      </CoreAdminContext>
    </MemoryRouter>,
  );

// The screen opens on the phone guide; the app passwords are one tab away.
const openPasswords = () =>
  page.getByRole("tab", { name: "App passwords" }).click();

// The header "+" opens the sheet; the sheet's own button creates the password.
const createDevice = async (name: string) => {
  await page.getByRole("button", { name: "Create app password" }).click();
  await page.getByLabelText("Device name").fill(name);
  await page.getByRole("button", { name: "Create", exact: true }).click();
};

describe("devices page", () => {
  it("offers one create button on an empty list, in the invitation, and moves it to the header once a device exists", async () => {
    const screen = await renderPage(memoryApi());
    await openPasswords();
    await expect.element(screen.getByText("No app password.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Create app password" }).elements(),
    ).toHaveLength(1);

    await createDevice("Marie's iPhone");

    await expect
      .element(screen.getByRole("button", { name: "Revoke Marie's iPhone" }))
      .toBeVisible();
    expect(
      screen.getByRole("button", { name: "Create app password" }).elements(),
    ).toHaveLength(1);
  });

  it("shows the secret once after creation, then the device in the list with its name and date", async () => {
    const screen = await renderPage(memoryApi());
    await openPasswords();
    await expect.element(screen.getByText("No app password.")).toBeVisible();

    await createDevice("Marie's iPhone");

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

  it("opens the create form in a sheet from the header plus and closes it after creation", async () => {
    await renderPage(memoryApi());
    await openPasswords();
    await expect
      .element(page.getByLabelText("Device name"))
      .not.toBeInTheDocument();

    await page.getByRole("button", { name: "Create app password" }).click();
    await expect.element(page.getByLabelText("Device name")).toHaveFocus();

    await page.getByLabelText("Device name").fill("Tablet");
    await page.getByRole("button", { name: "Create", exact: true }).click();

    await expect
      .element(page.getByLabelText("Device name"))
      .not.toBeInTheDocument();
  });

  it("replaces the secret when another device is created, so an old one is not shown again", async () => {
    const screen = await renderPage(memoryApi());
    await openPasswords();
    for (const name of ["One", "Two"]) {
      await createDevice(name);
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

  it("says a device name is needed and creates nothing when the name is empty", async () => {
    const screen = await renderPage(memoryApi());
    await openPasswords();
    await page.getByRole("button", { name: "Create app password" }).click();

    await page.getByRole("button", { name: "Create", exact: true }).click();

    await expect
      .element(screen.getByText("Enter a device name."))
      .toBeVisible();
    await expect
      .element(page.getByLabelText("Device name"))
      .toHaveAttribute("aria-invalid", "true");
    await expect
      .element(screen.getByText("secret-1-abc"))
      .not.toBeInTheDocument();
    await expect.element(screen.getByText("No app password.")).toBeVisible();
  });

  it("shows an error with a retry when the account cannot be loaded, then lists the devices after the retry", async () => {
    const base = memoryApi([
      {
        id: "p0",
        description: "Old tablet",
        createdAt: "2026-10-01T08:00:00Z",
        expiresAt: null,
      },
    ]);
    let shouldFail = true;
    const api: PhonesApi = {
      ...base,
      account: async () => {
        if (shouldFail) throw new HttpError("crm.errors.server", 500);
        return base.account();
      },
    };
    const screen = await renderPage(api);
    await openPasswords();
    await expect
      .element(screen.getByText("Cannot load the data"))
      .toBeVisible();

    shouldFail = false;
    await page.getByRole("button", { name: "Try again" }).click();

    await expect.element(screen.getByText("Old tablet")).toBeVisible();
    await expect
      .element(screen.getByText("Cannot load the data"))
      .not.toBeInTheDocument();
  });

  it("tells the user to copy by hand when the clipboard refuses, and keeps the secret visible", async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValue(new Error("denied"));
    try {
      const screen = await renderPage(memoryApi());
      await openPasswords();
      await createDevice("Phone");
      await expect.element(screen.getByText("secret-1-abc")).toBeVisible();

      await page.getByRole("button", { name: "Copy", exact: true }).click();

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
