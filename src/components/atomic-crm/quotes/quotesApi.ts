import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

export const QUOTE_STATUSES = ["draft", "sent", "accepted", "refused"] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export type QuoteLine = {
  productId?: number | null;
  label: string;
  quantity: number;
  unitPriceCents: number;
  vatRate: number;
  discountPercent: number;
};
export type Quote = {
  id: number;
  dealId: number;
  number: string;
  status: QuoteStatus;
  issuedOn: string;
  validUntil: string | null;
  notes: string | null;
  lines: QuoteLine[];
  totals: {
    vatByRate: { rate: number; vatCents: number }[];
    totalHtCents: number;
    totalTtcCents: number;
  };
};
export type QuoteInput = Omit<Quote, "id" | "number" | "totals">;
export type Product = {
  id: number;
  name: string;
  unitPriceCents: number;
  vatRate: number;
};

/** Client of `/api/quotes` and `/api/products`. */
export const createQuotesApi = (client: HttpClient = createHttpClient()) => ({
  async list(dealId: number): Promise<Quote[]> {
    return (await client.request<Quote[]>(`/api/quotes?dealId=${dealId}`)).data;
  },
  async create(input: QuoteInput): Promise<Quote> {
    return (
      await client.request<Quote>("/api/quotes", {
        method: "POST",
        json: input,
      })
    ).data;
  },
  async update(id: number, input: Partial<QuoteInput>): Promise<Quote> {
    return (
      await client.request<Quote>(`/api/quotes/${id}`, {
        method: "PATCH",
        json: input,
      })
    ).data;
  },
  async remove(id: number): Promise<void> {
    await client.request(`/api/quotes/${id}`, { method: "DELETE" });
  },
  async products(): Promise<Product[]> {
    return (await client.request<Product[]>("/api/products")).data;
  },
  async addProduct(input: Omit<Product, "id">): Promise<Product> {
    return (
      await client.request<Product>("/api/products", {
        method: "POST",
        json: input,
      })
    ).data;
  },
});
export type QuotesApi = ReturnType<typeof createQuotesApi>;

export const pdfUrl = (id: number) => `/api/quotes/${id}/pdf`;

export const euros = (cents: number): string =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(
    cents / 100,
  );
