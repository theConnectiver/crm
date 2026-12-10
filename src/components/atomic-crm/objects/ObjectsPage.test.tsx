import { render } from "vitest-browser-react";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";
import { ObjectsPage } from "./ObjectsPage";
import { RecordForm } from "./RecordForm";
import type { CustomObject, ObjectsApi } from "./objectsApi";

const contrat: CustomObject = {
  id: 1,
  key: "contrat",
  label: "Contrat",
  label_plural: "Contrats",
  record_count: 2,
  fields: [
    {
      key: "nom",
      label: "Nom",
      type: "text",
      required: true,
      options: null,
      target: null,
    },
    {
      key: "etat",
      label: "État",
      type: "choice",
      required: false,
      options: ["ouvert", "clos"],
      target: null,
    },
  ],
};

describe("custom objects screens", () => {
  it("lists the defined objects with their number of records", async () => {
    const api = {
      list: vi.fn(async () => [contrat]),
    } as unknown as ObjectsApi;
    const screen = await render(
      <StoryWrapper i18nProvider={frenchProvider}>
        <ObjectsPage api={api} />
      </StoryWrapper>,
    );
    await expect.element(screen.getByText("Contrats")).toBeVisible();
    await expect.element(screen.getByText("2 fiches")).toBeVisible();
  });

  it("builds the form from the fields and submits the typed values", async () => {
    const onSubmit = vi.fn(async () => undefined);
    const screen = await render(
      <StoryWrapper i18nProvider={frenchProvider}>
        <RecordForm object={contrat} onSubmit={onSubmit} onCancel={vi.fn()} />
      </StoryWrapper>,
    );
    await screen.getByLabelText("Nom *").fill("Contrat Martin");
    await screen.getByLabelText("État").selectOptions("clos");
    await screen.getByRole("button", { name: "Enregistrer" }).click();
    expect(onSubmit).toHaveBeenCalledWith({
      nom: "Contrat Martin",
      etat: "clos",
    });
  });

  it("shows the server message when saving fails", async () => {
    const onSubmit = vi.fn(async () => {
      throw new Error("data.nom: required");
    });
    const screen = await render(
      <StoryWrapper i18nProvider={frenchProvider}>
        <RecordForm object={contrat} onSubmit={onSubmit} onCancel={vi.fn()} />
      </StoryWrapper>,
    );
    await screen.getByRole("button", { name: "Enregistrer" }).click();
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("data.nom: required");
  });
});
