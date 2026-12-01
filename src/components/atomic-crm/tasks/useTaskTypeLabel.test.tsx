import { render } from "vitest-browser-react";
import { I18nContextProvider } from "ra-core";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { defaultTaskTypes } from "../root/defaultConfiguration";
import { useTaskTypeLabel } from "./useTaskTypeLabel";

const Labels = () => {
  const label = useTaskTypeLabel();
  return (
    <ul>
      {[...defaultTaskTypes, { value: "custom", label: "Sur mesure" }].map(
        (type) => (
          <li key={type.value}>{label(type)}</li>
        ),
      )}
    </ul>
  );
};

describe("useTaskTypeLabel", () => {
  it("shows the task types in French, keeping a custom label", async () => {
    await i18nProvider.changeLocale("fr");
    const screen = await render(
      <I18nContextProvider value={i18nProvider}>
        <Labels />
      </I18nContextProvider>,
    );

    for (const text of ["Aucun", "Appel", "Réunion", "Relance", "Sur mesure"]) {
      await expect
        .element(screen.getByText(text, { exact: true }))
        .toBeVisible();
    }
    expect(screen.getByText("None", { exact: true }).query()).toBeNull();
    await i18nProvider.changeLocale("en");
  });
});
