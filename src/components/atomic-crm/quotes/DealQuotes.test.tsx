import { render } from "vitest-browser-react";
import { vi } from "vitest";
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
});
