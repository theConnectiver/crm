import { render } from "vitest-browser-react";
import { I18nContextProvider } from "ra-core";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { defaultNoteStatuses } from "../root/defaultConfiguration";
import { useStatusLabel } from "./useStatusLabel";

const Labels = () => {
  const label = useStatusLabel();
  return (
    <ul>
      {[...defaultNoteStatuses, { value: "custom", label: "Sur mesure" }].map(
        (status) => (
          <li key={status.value}>{label(status)}</li>
        ),
      )}
    </ul>
  );
};

describe("useStatusLabel", () => {
  it("shows the statuses in French and never in English, keeping a custom label", async () => {
    await i18nProvider.changeLocale("fr");
    const screen = await render(
      <I18nContextProvider value={i18nProvider}>
        <Labels />
      </I18nContextProvider>,
    );

    for (const text of [
      "Froid",
      "Tiède",
      "Chaud",
      "En contrat",
      "Sur mesure",
    ]) {
      await expect
        .element(screen.getByText(text, { exact: true }))
        .toBeVisible();
    }
    for (const text of ["Cold", "Warm", "Hot", "In Contract"]) {
      await expect.element(screen.getByText(text)).not.toBeInTheDocument();
    }
    await i18nProvider.changeLocale("en");
  });
});
