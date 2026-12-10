import { render } from "vitest-browser-react";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";
import { SequencesPage } from "./SequencesPage";
import type { Sequence, SequencesApi } from "./sequencesApi";

const relance: Sequence = {
  id: 4,
  name: "Relance Camille Martin",
  steps: [
    { dayOffset: 0, kind: "task", text: "Appeler Camille Martin", draft: null },
    {
      dayOffset: 3,
      kind: "mail_draft",
      text: "Relancer par mail",
      draft: "Bonjour",
    },
  ],
};
const apiWith = (items: Sequence[]) =>
  ({
    list: vi.fn(async () => items),
    create: vi.fn(async (input) => ({ id: 9, ...input })),
    update: vi.fn(async (id, input) => ({ id, ...input })),
    remove: vi.fn(async () => undefined),
  }) as unknown as SequencesApi;
const view = (api: SequencesApi) =>
  render(
    <StoryWrapper i18nProvider={frenchProvider}>
      <SequencesPage api={api} />
    </StoryWrapper>,
  );

describe("SequencesPage", () => {
  it("lists each sequence with its ordered steps", async () => {
    const screen = await view(apiWith([relance]));
    await expect
      .element(screen.getByText("Relance Camille Martin"))
      .toBeVisible();
    await expect
      .element(screen.getByText(/J\+3 · Brouillon de mail : Relancer par mail/))
      .toBeVisible();
  });

  it("says when there is no sequence", async () => {
    const screen = await view(apiWith([]));
    await expect.element(screen.getByText("Aucune séquence.")).toBeVisible();
  });

  it("creates a two-step sequence from the form", async () => {
    const api = apiWith([]);
    const screen = await view(api);
    await screen.getByRole("button", { name: "Nouvelle séquence" }).click();
    await screen.getByLabelText("Nom de la séquence").fill("Relance");
    await screen.getByLabelText("Texte de la tâche").fill("Appeler");
    await screen.getByRole("button", { name: "Ajouter une étape" }).click();
    await screen.getByLabelText("Texte de la tâche").nth(1).fill("Écrire");
    await screen.getByLabelText("Jour (J+)").nth(1).fill("3");
    await screen
      .getByRole("button", { name: "Enregistrer la séquence" })
      .click();
    await vi.waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    const sent = vi.mocked(api.create).mock.calls[0][0];
    expect(sent.name).toBe("Relance");
    expect(sent.steps.map((s) => [s.dayOffset, s.text])).toEqual([
      [0, "Appeler"],
      [3, "Écrire"],
    ]);
  });

  it("refuses to save a sequence without a name", async () => {
    const api = apiWith([]);
    const screen = await view(api);
    await screen.getByRole("button", { name: "Nouvelle séquence" }).click();
    await screen.getByLabelText("Texte de la tâche").fill("Appeler");
    await screen
      .getByRole("button", { name: "Enregistrer la séquence" })
      .click();
    await expect.element(screen.getByRole("alert")).toBeVisible();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("edits an existing sequence", async () => {
    const api = apiWith([relance]);
    const screen = await view(api);
    await screen.getByRole("button", { name: "Modifier la séquence" }).click();
    await screen.getByLabelText("Nom de la séquence").fill("Relance 2");
    await screen
      .getByRole("button", { name: "Enregistrer la séquence" })
      .click();
    await vi.waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.update).mock.calls[0][0]).toBe(4);
    expect(vi.mocked(api.update).mock.calls[0][1].name).toBe("Relance 2");
  });

  it("deletes only after the confirmation", async () => {
    const api = apiWith([relance]);
    const screen = await view(api);
    await screen.getByRole("button", { name: "Supprimer la séquence" }).click();
    expect(api.remove).not.toHaveBeenCalled();
    await screen
      .getByRole("button", { name: "Confirmer la suppression" })
      .click();
    await vi.waitFor(() => expect(api.remove).toHaveBeenCalledWith(4));
  });
});
