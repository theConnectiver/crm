import {
  CoreAdminContext,
  Form,
  ListContextProvider,
  ResourceContextProvider,
} from "ra-core";
import { beforeAll, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { ListNoResults } from "@/components/atomic-crm/simple-list/ListNoResults";
import { i18nProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";
import { ListPagination } from "./list-pagination";
import { FileInput } from "./file-input";

const listContext = {
  page: 1,
  perPage: 10,
  total: 42,
  hasPreviousPage: false,
  hasNextPage: true,
  setPage: () => {},
  setPerPage: () => {},
  filterValues: {},
  setFilters: () => {},
} as never;

const wrap = (children: React.ReactNode) => (
  <CoreAdminContext i18nProvider={i18nProvider}>
    <ResourceContextProvider value="contacts">
      <ListContextProvider value={listContext}>{children}</ListContextProvider>
    </ResourceContextProvider>
  </CoreAdminContext>
);

describe("generic components in the default locale", () => {
  beforeAll(() => i18nProvider.changeLocale("fr"));

  it("shows the empty list message in French", async () => {
    const screen = await render(wrap(<ListNoResults />));

    await expect.element(screen.getByText("Aucun résultat.")).toBeVisible();
  });

  it("shows the pagination range and labels in French", async () => {
    const screen = await render(wrap(<ListPagination />));

    await expect.element(screen.getByText("1-10 sur 42")).toBeVisible();
    await expect.element(screen.getByText("Lignes par page")).toBeVisible();
    await expect.element(screen.getByLabelText("Suivant")).toBeVisible();
  });

  it("labels the file input Fichier and keeps the drop text in French", async () => {
    const screen = await render(
      wrap(
        <Form>
          <FileInput source="file" />
        </Form>,
      ),
    );

    await expect.element(screen.getByText("Fichier")).toBeVisible();
    await expect.element(screen.getByText("File")).not.toBeInTheDocument();
  });
});
