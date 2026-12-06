import { HttpError, I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { AccountsApiContext, type AccountsApi } from "./accountsApi";
import { AdminApiContext, type AdminApi } from "./adminApi";
import { AdministrationPage } from "./AdministrationPage";
import { ServerApiContext, type ServerApi } from "./serverApi";

const data = {
  users: [{ id: 1, email: "root@example.test", role: "super-admin" }],
} as unknown as Partial<Db>;

const failing = {
  listDomains: async () => [],
  createDomain: async () => {
    throw new HttpError(
      "/name: must be a domain name such as example.com",
      422,
    );
  },
} as unknown as AdminApi;
const noAccounts = { list: async () => [] } as unknown as AccountsApi;
const noServer = {
  todo: async () => ({ items: [], partial: false }),
  queue: async () => ({ items: [], total: 0, partial: false }),
} as unknown as ServerApi;

describe("Administration error messages", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("shows a refused domain name in French, never the server's English text", async () => {
    await render(
      <StoryWrapper
        data={data}
        authProvider={{
          getIdentity: async () => ({
            id: "root@example.test",
            fullName: "root@example.test",
          }),
        }}
      >
        <AdminApiContext.Provider value={failing}>
          <AccountsApiContext.Provider value={noAccounts}>
            <ServerApiContext.Provider value={noServer}>
              <I18nContextProvider value={i18nProvider}>
                <AdministrationPage />
              </I18nContextProvider>
            </ServerApiContext.Provider>
          </AccountsApiContext.Provider>
        </AdminApiContext.Provider>
      </StoryWrapper>,
    );

    await page.getByRole("tab", { name: "Domaines" }).click();
    await page.getByRole("button", { name: "Ajouter le domaine" }).click();
    await page.getByLabelText("Nom du domaine").fill("pas un domaine");
    await page.getByRole("button", { name: "Enregistrer" }).click();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(
        "Saisissez un nom de domaine valide, par exemple exemple.fr.",
      );
    expect(document.body.innerText).not.toMatch(/must be/);
  });
});
