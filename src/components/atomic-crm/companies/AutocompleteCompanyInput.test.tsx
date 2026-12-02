import { Form } from "ra-core";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";

import { ReferenceInput } from "@/components/admin/reference-input";
import { i18nProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";
import { buildCompany, StoryWrapper } from "@/test/StoryWrapper";

import { AutocompleteCompanyInput } from "./AutocompleteCompanyInput";

describe("AutocompleteCompanyInput", () => {
  it("keeps the current company when creating a new one fails", async () => {
    // Arrange: a record already linked to Acme, and a create that rejects.
    const screen = await render(
      <StoryWrapper
        i18nProvider={i18nProvider}
        data={{ companies: [buildCompany({ id: 1, name: "Acme" })] }}
        dataProvider={{
          create: () => Promise.reject(new Error("Network error")),
        }}
      >
        <Form record={{ company_id: 1 }}>
          <ReferenceInput source="company_id" reference="companies">
            <AutocompleteCompanyInput label="Company" />
          </ReferenceInput>
        </Form>
      </StoryWrapper>,
    );
    const combobox = screen.getByRole("combobox", { name: "Company" });
    await expect.element(combobox).toHaveTextContent("Acme");

    // Act
    await combobox.click();
    await screen.getByPlaceholder("Rechercher").fill("Foo");
    await screen.getByRole("option", { name: "Créer Foo" }).click();

    // Assert: the error is reported and the create sentinel was not stored
    // in place of the selected company.
    await expect
      .element(
        screen.getByText(
          "Une erreur s'est produite lors de la création de l'entreprise",
        ),
      )
      .toBeVisible();
    await expect.element(combobox).toHaveTextContent("Acme");
  });

  it("creates the company without a sales_id, the server sets the owner", async () => {
    // Arrange
    const create = vi.fn((_resource: string, params: { data: object }) =>
      Promise.resolve({ data: { id: 2, ...params.data } }),
    );
    const screen = await render(
      <StoryWrapper
        i18nProvider={i18nProvider}
        data={{ companies: [buildCompany({ id: 1, name: "Acme" })] }}
        dataProvider={{ create: create as never }}
      >
        <Form record={{ company_id: 1 }}>
          <ReferenceInput source="company_id" reference="companies">
            <AutocompleteCompanyInput label="Company" />
          </ReferenceInput>
        </Form>
      </StoryWrapper>,
    );
    const combobox = screen.getByRole("combobox", { name: "Company" });

    // Act
    await combobox.click();
    await screen.getByPlaceholder("Rechercher").fill("Foo");
    await screen.getByRole("option", { name: "Créer Foo" }).click();

    // Assert
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    expect(Object.keys(create.mock.calls[0][1].data)).not.toContain("sales_id");
  });
});
