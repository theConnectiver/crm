import { render } from "vitest-browser-react";
import { I18nContextProvider } from "ra-core";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { StatusSelector } from "./StatusSelector";

describe("StatusSelector", () => {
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
});
