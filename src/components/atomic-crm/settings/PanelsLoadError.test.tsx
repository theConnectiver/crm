import { CoreAdminContext, memoryStore } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import type { SettingsApi } from "./settingsApi";
import { RulesPanel } from "./RulesPanel";
import { SignaturePanel } from "./SignaturePanel";

const accounts = [{ accountId: "acc-a", email: "alice@example.test" }];

const mount = (api: Partial<SettingsApi>, panel: "rules" | "signature") => {
  const props = {
    api: api as SettingsApi,
    accounts,
    accountId: "acc-a",
    onAccount: () => {},
  };
  return render(
    <CoreAdminContext i18nProvider={testI18nProvider} store={memoryStore()}>
      {panel === "rules" ? (
        <RulesPanel {...props} />
      ) : (
        <SignaturePanel {...props} />
      )}
    </CoreAdminContext>,
  );
};

describe("settings panels when loading fails", () => {
  it("shows the error in the signature panel and loads again after Try again", async () => {
    // Arrange
    let calls = 0;
    await mount(
      {
        identities: async () => {
          calls += 1;
          if (calls === 1) throw new Error("offline");
          return [
            {
              id: "i1",
              name: "Alice",
              email: "alice@example.test",
              signatureHtml: "Alice",
            },
          ];
        },
      },
      "signature",
    );
    await expect.element(page.getByRole("alert")).toBeVisible();

    // Act
    await page.getByRole("button", { name: "Try again" }).click();

    // Assert
    await expect
      .element(page.getByRole("textbox", { name: "Signature" }))
      .toBeEnabled();
  });

  it("shows the error in the rules panel and loads again after Try again", async () => {
    // Arrange
    let calls = 0;
    await mount(
      {
        filters: async () => {
          calls += 1;
          if (calls === 1) throw new Error("offline");
          return [];
        },
        mailboxes: async () => [],
      },
      "rules",
    );
    await expect.element(page.getByRole("alert")).toBeVisible();

    // Act
    await page.getByRole("button", { name: "Try again" }).click();

    // Assert
    await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
    expect(calls).toBe(2);
  });
});
