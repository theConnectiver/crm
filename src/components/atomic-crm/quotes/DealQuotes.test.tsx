import { render } from "vitest-browser-react";
import { vi } from "vitest";
import { userEvent } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";
import { DealQuotes } from "./DealQuotes";
import type { Quote, QuotesApi } from "./quotesApi";

const quote: Quote = {
  id: 7,
  dealId: 3,
  number: "DEV-2026-0007",
  status: "sent",
  issuedOn: "2026-03-01",
  validUntil: null,
  notes: null,
  lines: [],
  totals: { vatByRate: [], totalHtCents: 23000, totalTtcCents: 26875 },
};
const apiWith = (items: Quote[]) =>
  ({
    list: vi.fn(async () => items),
    products: vi.fn(async () => []),
  }) as unknown as QuotesApi;
const view = (api: QuotesApi) =>
  render(
    <StoryWrapper i18nProvider={frenchProvider}>
      <DealQuotes dealId={3} api={api} />
    </StoryWrapper>,
  );

describe("DealQuotes", () => {
  it("lists the quotes of the deal with status, TTC total and a PDF link", async () => {
    const screen = await view(apiWith([quote]));
    await expect.element(screen.getByText("DEV-2026-0007")).toBeVisible();
    await expect.element(screen.getByText(/Envoyé/)).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Télécharger le PDF" }))
      .toHaveAttribute("href", "/api/quotes/7/pdf");
  });

  it("says when the deal has no quote and opens the editor from the add action", async () => {
    const screen = await view(apiWith([]));
    await expect
      .element(screen.getByText("Aucun devis pour cette affaire."))
      .toBeVisible();
    await screen.getByRole("button", { name: "Nouveau devis" }).click();
    await expect.element(screen.getByLabelText("Désignation")).toBeVisible();
  });

  describe("deleting a quote", () => {
    const open = async (api: QuotesApi) => {
      const screen = await view(api);
      await screen.getByRole("button", { name: "Supprimer le devis" }).click();
      return screen;
    };
    const removable = (remove: () => Promise<void>) =>
      ({ ...apiWith([quote]), remove: vi.fn(remove) }) as unknown as QuotesApi;

    it("asks for confirmation naming the quote and keeps it when cancelled", async () => {
      const api = removable(async () => {});
      const screen = await open(api);
      await expect
        .element(screen.getByText(/DEV-2026-0007 \(.*TTC\)/))
        .toBeVisible();
      await screen.getByRole("button", { name: "Annuler" }).click();
      expect(api.remove).not.toHaveBeenCalled();
      await expect.element(screen.getByText("DEV-2026-0007")).toBeVisible();
    });

    it("deletes the quote and refreshes the list once confirmed", async () => {
      const list = vi.fn().mockResolvedValueOnce([quote]).mockResolvedValue([]);
      const api = {
        ...removable(async () => {}),
        list,
      } as unknown as QuotesApi;
      const screen = await open(api);
      await screen
        .getByRole("button", { name: "Supprimer", exact: true })
        .click();
      expect(api.remove).toHaveBeenCalledWith(7);
      await expect
        .element(screen.getByText("Aucun devis pour cette affaire."))
        .toBeVisible();
    });

    it("keeps the quote and shows the error when the server refuses", async () => {
      const api = removable(async () => {
        throw new Error("500");
      });
      const screen = await open(api);
      await screen
        .getByRole("button", { name: "Supprimer", exact: true })
        .click();
      await expect
        .element(screen.getByText("Le devis n'a pas pu être supprimé."))
        .toBeVisible();
      await expect.element(screen.getByText("DEV-2026-0007")).toBeVisible();
    });

    it("closes the dialog with Escape without deleting", async () => {
      const api = removable(async () => {});
      const screen = await open(api);
      await expect.element(screen.getByRole("dialog")).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
      expect(api.remove).not.toHaveBeenCalled();
    });
  });

  describe("saving a quote", () => {
    const editing = async (create: () => Promise<Quote>) => {
      const api = {
        ...apiWith([]),
        create: vi.fn(create),
      } as unknown as QuotesApi;
      const screen = await view(api);
      await screen.getByRole("button", { name: "Nouveau devis" }).click();
      await screen.getByLabelText("Désignation").fill("Conseil");
      return { api, screen };
    };

    it("shows an inline error and does not call the API when the quantity is zero", async () => {
      const { api, screen } = await editing(async () => quote);
      await screen.getByLabelText("Quantité").fill("0");
      await screen
        .getByRole("button", { name: "Enregistrer le devis" })
        .click();
      await expect
        .element(screen.getByText("La quantité doit être supérieure à 0."))
        .toBeVisible();
      expect(api.create).not.toHaveBeenCalled();
    });

    it("shows an error notification and keeps the editor open when the server refuses", async () => {
      const { screen } = await editing(async () => {
        throw new Error("400");
      });
      await screen
        .getByRole("button", { name: "Enregistrer le devis" })
        .click();
      await expect
        .element(screen.getByText("Le devis n'a pas pu être enregistré."))
        .toBeVisible();
      await expect.element(screen.getByLabelText("Désignation")).toBeVisible();
    });
  });
});
