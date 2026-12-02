import {
  CoreAdminContext,
  ResourceContextProvider,
  type DataProvider,
  HttpError,
} from "ra-core";
import { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { StoryWrapper, createTestAuthProvider } from "@/test/StoryWrapper";
import { CompanyList } from "../companies/CompanyList";
import { ContactList } from "../contacts/ContactList";
import { TasksListByDueDate } from "../tasks/TasksListByDueDate";

// A server that is down: every read fails, so a screen has to say so instead
// of claiming that the list holds nothing.
const failingProvider = (): DataProvider =>
  new Proxy({} as DataProvider, {
    get: () => async () => {
      throw new HttpError("crm.errors.server", 500);
    },
  });

const Wrapper = ({ children }: { children: ReactNode }) => (
  <StoryWrapper>
    <CoreAdminContext
      queryClient={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
      dataProvider={failingProvider()}
      authProvider={createTestAuthProvider()}
      i18nProvider={i18nProvider}
    >
      {children}
    </CoreAdminContext>
  </StoryWrapper>
);

describe("a list that fails to load", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it.each([
    ["companies", "companies", <CompanyList key="c" />],
    ["contacts", "contacts", <ContactList key="k" />],
    ["tasks", "tasks", <TasksListByDueDate key="t" />],
  ])(
    "shows the error state with a retry action on %s, not the empty state",
    async (_name, resource, list) => {
      await render(
        <Wrapper>
          <ResourceContextProvider value={resource}>
            {list}
          </ResourceContextProvider>
        </Wrapper>,
      );

      await expect
        .element(page.getByText("Impossible de charger les données"))
        .toBeVisible();
      await expect
        .element(page.getByRole("button", { name: "Réessayer" }))
        .toBeVisible();
    },
  );
});
