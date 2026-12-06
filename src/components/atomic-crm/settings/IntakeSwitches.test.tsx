import { CoreAdminContext, memoryStore } from "ra-core";
import { beforeEach, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { IntakeSwitches } from "./IntakeSwitches";
import type { IntakePrefs } from "./settingsApi";

const memoryApi = (
  over: Partial<Parameters<typeof IntakeSwitches>[0]["api"]> = {},
) => {
  let prefs: IntakePrefs = { autoInvitations: true, autoAppointments: true };
  return {
    intakePrefs: vi.fn(async () => prefs),
    saveIntakePrefs: vi.fn(async (next: IntakePrefs) => (prefs = next)),
    ...over,
  };
};

const renderSwitches = (api: ReturnType<typeof memoryApi>) =>
  render(
    <CoreAdminContext i18nProvider={i18nProvider} store={memoryStore()}>
      <Toaster />
      <IntakeSwitches api={api} />
    </CoreAdminContext>,
  );

const SWITCH = /invitations vérifiées/;
const APPOINTMENTS = /rendez-vous détectés/;

describe("intake switches", () => {
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addListener: () => {},
      removeListener: () => {},
    })) as never;
  });

  it("shows both switches on by default, in French, with a target of at least 44 px", async () => {
    await renderSwitches(memoryApi());

    for (const name of [SWITCH, APPOINTMENTS]) {
      const toggle = page.getByRole("switch", { name });
      await expect.element(toggle).toBeChecked();
      const row = toggle.element().closest("label")!;
      expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
  });

  it("saves the invitation switch when the person turns it off, leaving the other as it is", async () => {
    const api = memoryApi();
    await renderSwitches(api);

    await page.getByRole("switch", { name: SWITCH }).click();

    await expect
      .element(page.getByRole("switch", { name: SWITCH }))
      .not.toBeChecked();
    expect(api.saveIntakePrefs).toHaveBeenCalledWith({
      autoInvitations: false,
      autoAppointments: true,
    });
  });

  it("saves the appointment switch when the person turns it off, leaving the other as it is", async () => {
    const api = memoryApi();
    await renderSwitches(api);

    await page.getByRole("switch", { name: APPOINTMENTS }).click();

    await expect
      .element(page.getByRole("switch", { name: APPOINTMENTS }))
      .not.toBeChecked();
    await expect
      .element(page.getByRole("switch", { name: SWITCH }))
      .toBeChecked();
    expect(api.saveIntakePrefs).toHaveBeenCalledWith({
      autoInvitations: true,
      autoAppointments: false,
    });
  });

  it("shows the saved toast after every toggle, not only the first", async () => {
    await renderSwitches(memoryApi());
    const toggle = page.getByRole("switch", { name: SWITCH });

    await toggle.click();
    await expect.element(page.getByText("Enregistré.")).toBeVisible();
    // Clear the first outcome so the second one has to appear by itself.
    toast.dismiss();
    await expect.element(page.getByText("Enregistré.")).not.toBeInTheDocument();
    await toggle.click();

    await expect.element(page.getByText("Enregistré.")).toBeVisible();
  });

  it("puts the appointment switch back and says so when the save fails", async () => {
    const api = memoryApi({
      saveIntakePrefs: vi.fn(async () => {
        throw new Error("down");
      }),
    });
    await renderSwitches(api);

    await page.getByRole("switch", { name: APPOINTMENTS }).click();

    await expect
      .element(page.getByRole("switch", { name: APPOINTMENTS }))
      .toBeChecked();
    await expect.element(page.getByText(/Réessayez/)).toBeVisible();
  });
});
