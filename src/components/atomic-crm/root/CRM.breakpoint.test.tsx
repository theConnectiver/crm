import { memoryStore, I18nContextProvider } from "ra-core";
import { useMemo } from "react";
import { MemoryRouter } from "react-router";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { describe, expect, it } from "vitest";
import polyglotI18nProvider from "ra-i18n-polyglot";
import englishMessages from "ra-language-english";
import { mergeTranslations } from "ra-core";

import { createCrmDb, createTestAuthProvider } from "@/test/StoryWrapper";
import { CRM } from "./CRM";
import { createDataProvider } from "../providers/fakerest";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import englishShell from "../providers/commons/messages/shell.en";
import englishServer from "../providers/commons/messages/server.en";
import englishMisc from "../providers/commons/messages/misc.en";
import { englishCrmMessages } from "../providers/commons/englishCrmMessages";

const i18nProvider = polyglotI18nProvider(
  () =>
    mergeTranslations(
      englishMessages,
      englishCrmMessages,
      englishShell,
      englishServer,
      englishMisc,
    ),
  "en",
  [{ locale: "en", name: "English" }],
  { allowMissing: true },
);

const App = () => {
  const dataProvider = useMemo(
    () =>
      createDataProvider({
        db: createCrmDb({
          users: [{ id: 1, email: "root@example.test", role: "super-admin" }],
        } as unknown as Partial<Db>),
        silent: true,
      }),
    [],
  );
  const store = useMemo(() => memoryStore(), []);
  return (
    <I18nContextProvider value={i18nProvider}>
      <MemoryRouter initialEntries={["/import"]}>
        <CRM
          authProvider={createTestAuthProvider()}
          dataProvider={dataProvider}
          i18nProvider={i18nProvider}
          store={store}
        />
      </MemoryRouter>
    </I18nContextProvider>
  );
};

describe("crossing the 768 px breakpoint", () => {
  it("keeps the selected import file and its preview on the same screen", async () => {
    await page.viewport(1440, 900);
    const screen = await render(<App />);
    const input =
      screen.container.querySelector<HTMLInputElement>("input[type=file]");
    await expect
      .poll(() => input ?? screen.container.querySelector("input[type=file]"))
      .not.toBeNull();
    const file = new File(["first_name,last_name\nAda,Lovelace\n"], "c.csv", {
      type: "text/csv",
    });
    await page
      .elementLocator(screen.container.querySelector("input[type=file]")!)
      .upload(file as unknown as string);
    await expect.element(screen.getByText("Lovelace")).toBeVisible();

    await page.viewport(360, 780);
    await expect
      .element(
        screen.getByRole("navigation", { name: "Main navigation" }).first(),
      )
      .toBeVisible();
    await expect.element(screen.getByText("Lovelace")).toBeVisible();

    await page.viewport(1440, 900);
    await expect.element(screen.getByText("Lovelace")).toBeVisible();
  });
});
