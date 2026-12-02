import { CoreAdminContext, Form } from "ra-core";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";

import { i18nProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";

import { AutocompleteInput } from "./autocomplete-input";

describe("AutocompleteInput", () => {
  it("shows the search placeholder and empty message in French", async () => {
    const screen = await render(
      <CoreAdminContext i18nProvider={i18nProvider}>
        <Form record={{}}>
          <AutocompleteInput source="company" choices={[]} label="Entreprise" />
        </Form>
      </CoreAdminContext>,
    );
    await screen.getByRole("combobox").click();

    await expect.element(screen.getByPlaceholder("Rechercher")).toBeVisible();
    await expect.element(screen.getByText("Aucun résultat.")).toBeVisible();
    expect(document.body.textContent).not.toContain("No matching item found");
  });
});
