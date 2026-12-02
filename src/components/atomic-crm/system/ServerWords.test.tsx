import { CoreAdminContext, memoryStore } from "ra-core";
import polyglotI18nProvider from "ra-i18n-polyglot";
import { render } from "vitest-browser-react";

import fr from "../providers/commons/messages/system.fr";
import { useServerWord } from "./hooks";

const french = polyglotI18nProvider(
  () => ({ crm: { system: fr.crm.system } }) as never,
  "fr",
);

const Words = ({ values }: { values: [string, string][] }) => {
  const word = useServerWord();
  return (
    <ul>
      {values.map(([group, value]) => (
        <li key={`${group}-${value}`}>
          {word(group as "level" | "result" | "disposition", value)}
        </li>
      ))}
    </ul>
  );
};

describe("words sent by the mail server", () => {
  it("shows a level, a verdict and a decision in French, never the raw English word", async () => {
    const screen = await render(
      <CoreAdminContext i18nProvider={french} store={memoryStore()}>
        <Words
          values={[
            ["level", "error"],
            ["result", "pass"],
            ["disposition", "none"],
          ]}
        />
      </CoreAdminContext>,
    );

    await expect.element(screen.getByText("Erreur")).toBeVisible();
    await expect.element(screen.getByText("Réussi")).toBeVisible();
    await expect.element(screen.getByText("Aucune")).toBeVisible();
  });

  it("leaves a value it does not know as the server sent it", async () => {
    const screen = await render(
      <CoreAdminContext i18nProvider={french} store={memoryStore()}>
        <Words values={[["level", "audit"]]} />
      </CoreAdminContext>,
    );

    await expect.element(screen.getByText("audit")).toBeVisible();
  });
});
