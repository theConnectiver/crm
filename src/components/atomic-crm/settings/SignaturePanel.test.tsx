import { CoreAdminContext, memoryStore } from "ra-core";
import { render } from "vitest-browser-react";
import { afterEach } from "vitest";
import { page } from "vitest/browser";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import type { SettingsApi, SettingsIdentity } from "./settingsApi";
import { SignaturePanel } from "./SignaturePanel";

const identities = (count: 1 | 2): SettingsIdentity[] =>
  [
    {
      id: "i1",
      name: "Alice",
      email: "alice@example.test",
      signatureHtml: "Alice<br>Cosmo",
    },
    {
      id: "i2",
      name: "Sales",
      email: "sales@example.test",
      signatureHtml: "Sales team",
    },
  ].slice(0, count);

const renderPanel = (count: 1 | 2) => {
  const api = {
    identities: async () => identities(count),
    saveSignature: async (_a: string, _i: string, html: string) => ({
      signatureHtml: html,
    }),
  } as unknown as SettingsApi;
  return render(
    <CoreAdminContext i18nProvider={testI18nProvider} store={memoryStore()}>
      <SignaturePanel
        api={api}
        accounts={[{ accountId: "acc-a", email: "alice@example.test" }]}
        accountId="acc-a"
        onAccount={() => {}}
      />
    </CoreAdminContext>,
  );
};

describe("signature panel", () => {
  afterEach(() => page.viewport(1280, 800));

  it("offers one identity list and no radio button when the mailbox has two addresses", async () => {
    const screen = await renderPanel(2);

    await expect
      .element(screen.getByRole("combobox", { name: "Address" }))
      .toBeVisible();
    expect(screen.getByRole("combobox").elements()).toHaveLength(1);
    expect(document.querySelector('input[type="radio"]')).toBeNull();
  });

  it("shows the signature of the picked address in the box and in the only preview", async () => {
    const screen = await renderPanel(2);
    await expect
      .element(screen.getByRole("textbox", { name: "Signature" }))
      .toHaveValue("Alice\nCosmo");

    await screen.getByRole("combobox", { name: "Address" }).click();
    await screen.getByRole("option", { name: "sales@example.test" }).click();

    await expect
      .element(screen.getByRole("textbox", { name: "Signature" }))
      .toHaveValue("Sales team");
    expect(
      screen.getByText("Preview at the bottom of a message").elements(),
    ).toHaveLength(1);
    await expect.element(screen.getByText(/^--\s+Sales team$/)).toBeVisible();
  });

  it("shows no list when the mailbox has a single address", async () => {
    const screen = await renderPanel(1);

    await expect
      .element(screen.getByRole("textbox", { name: "Signature" }))
      .toHaveValue("Alice\nCosmo");
    expect(screen.getByRole("combobox").elements()).toHaveLength(0);
  });

  it.each([360, 390, 430])(
    "makes the list a 44 px target that fits the screen at %i px",
    async (width) => {
      await page.viewport(width, 844);
      const screen = await renderPanel(2);

      const trigger = screen.getByRole("combobox", { name: "Address" });
      await expect.element(trigger).toBeVisible();
      const box = (trigger.element() as HTMLElement).getBoundingClientRect();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.right).toBeLessThanOrEqual(window.innerWidth);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
        window.innerWidth,
      );
    },
  );
  it("keeps the signature box disabled until the addresses are loaded", async () => {
    // Arrange: identities that never resolve
    const api = {
      identities: () => new Promise(() => {}),
    } as unknown as SettingsApi;
    const screen = await render(
      <CoreAdminContext i18nProvider={testI18nProvider} store={memoryStore()}>
        <SignaturePanel
          api={api}
          accounts={[{ accountId: "acc-a", email: "alice@example.test" }]}
          accountId="acc-a"
          onAccount={() => {}}
        />
      </CoreAdminContext>,
    );

    // Assert: typing cannot be lost to the late load
    await expect
      .element(screen.getByRole("textbox", { name: "Signature" }))
      .toBeDisabled();
  });
});
