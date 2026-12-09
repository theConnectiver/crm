import { CoreAdminContext, memoryStore } from "ra-core";
import { render } from "vitest-browser-react";
import { afterEach, expect, vi } from "vitest";
import { page } from "vitest/browser";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import { KillSwitchPanel } from "./KillSwitchPanel";

const renderPanel = (revokeAllAccess: () => Promise<unknown>) =>
  render(
    <CoreAdminContext i18nProvider={testI18nProvider} store={memoryStore()}>
      <KillSwitchPanel api={{ revokeAllAccess } as never} />
    </CoreAdminContext>,
  );

describe("kill switch panel", () => {
  afterEach(() => page.viewport(1280, 800));

  it("asks for confirmation and revokes nothing when the user cancels", async () => {
    const revoke = vi.fn(async () => ({ grants: 0, keys: 0 }));
    const screen = await renderPanel(revoke);
    await screen.getByRole("button", { name: "Revoke all my access" }).click();
    await expect
      .element(screen.getByText("Revoke all your access?"))
      .toBeVisible();
    await screen.getByRole("button", { name: "Cancel" }).click();
    await expect
      .element(screen.getByText("Revoke all your access?"))
      .not.toBeInTheDocument();
    expect(revoke).not.toHaveBeenCalled();
  });

  it("revokes once the user confirms and closes the dialog", async () => {
    const revoke = vi.fn(async () => ({ grants: 2, keys: 1 }));
    const screen = await renderPanel(revoke);
    await screen.getByRole("button", { name: "Revoke all my access" }).click();
    await screen
      .getByRole("dialog")
      .getByRole("button", { name: "Revoke all my access" })
      .click();
    await expect.poll(() => revoke.mock.calls.length).toBe(1);
    await expect
      .element(screen.getByText("Revoke all your access?"))
      .not.toBeInTheDocument();
  });

  it("keeps buttons at least 44 px high under 768 px", async () => {
    await page.viewport(390, 800);
    const screen = await renderPanel(async () => ({ grants: 0, keys: 0 }));
    const button = screen.getByRole("button", {
      name: "Revoke all my access",
    });
    await expect.element(button).toBeVisible();
    expect(
      (await button.element()).getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);
  });
});
