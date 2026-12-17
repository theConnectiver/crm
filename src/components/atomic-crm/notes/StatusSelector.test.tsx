import { render } from "vitest-browser-react";
import { I18nContextProvider } from "ra-core";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { StatusSelector } from "./StatusSelector";

const mockIsMobile = vi.hoisted(() => vi.fn(() => false));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: mockIsMobile }));

describe("StatusSelector", () => {
  beforeEach(() => {
    mockIsMobile.mockReturnValue(false);
  });

  it("shows the current status and the options in French, never in English", async () => {
    await i18nProvider.changeLocale("fr");
    const screen = await render(
      <I18nContextProvider value={i18nProvider}>
        <StatusSelector status="cold" setStatus={() => {}} />
      </I18nContextProvider>,
    );

    await expect.element(screen.getByText("Froid")).toBeVisible();
    await expect.element(screen.getByText("Cold")).not.toBeInTheDocument();
    await i18nProvider.changeLocale("en");
  });

  it("exposes the current status by text under the Status name, not by colour", async () => {
    await i18nProvider.changeLocale("en");
    const screen = await render(
      <I18nContextProvider value={i18nProvider}>
        <StatusSelector status="cold" setStatus={() => {}} />
      </I18nContextProvider>,
    );

    const trigger = screen.getByRole("combobox", { name: "Status" });
    await expect.element(trigger).toHaveTextContent("Cold");
  });

  it("on mobile, names the native control Status with the current status as text and hides the colour dot", async () => {
    mockIsMobile.mockReturnValue(true);
    await i18nProvider.changeLocale("en");
    const screen = await render(
      <I18nContextProvider value={i18nProvider}>
        <StatusSelector status="cold" setStatus={() => {}} />
      </I18nContextProvider>,
    );

    const control = screen.getByRole("combobox", { name: "Status" });
    await expect.element(control).toHaveDisplayValue("Cold");
    const dot = screen.container.querySelector('span[style*="background"]');
    expect(dot?.getAttribute("aria-hidden")).toBe("true");
  });
});
