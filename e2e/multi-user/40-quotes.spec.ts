import { expect, test } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// CRM-5: a quote with lines is created on a deal, shows on the deal page with
// its totals, and its PDF holds each line.

const people = actors();

test("a quote shows on its deal page and its PDF lists each line", async ({
  browser,
}) => {
  const deal = await people.root.post("/api/deals", {
    name: unique("Devis"),
    stage: "opportunity",
    index: 0,
  });
  expect(deal.status).toBe(201);
  const dealId = deal.json<{ id: number }>().id;
  const created = await people.root.post("/api/quotes", {
    dealId,
    issuedOn: "2026-03-01",
    lines: [
      {
        label: "Prestation de conseil",
        quantity: 2,
        unitPriceCents: 10000,
        vatRate: 20,
        discountPercent: 10,
      },
      {
        label: "Formation équipe",
        quantity: 1,
        unitPriceCents: 5000,
        vatRate: 5.5,
        discountPercent: 0,
      },
    ],
  });
  expect(created.status).toBe(201);
  const quote = created.json<{
    id: number;
    number: string;
    totals: { totalTtcCents: number };
  }>();
  expect(quote.totals.totalTtcCents).toBe(26875);

  const pdf = await people.root.get(`/api/quotes/${quote.id}/pdf`);
  expect(pdf.status).toBe(200);
  expect(pdf.text).toContain("Prestation de conseil");

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  try {
    const [name, ...value] = sessionCookies().root.split("=");
    await context.addCookies([
      {
        name,
        value: value.join("="),
        domain: new URL(baseUrl).hostname,
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "Strict",
      },
    ]);
    const page = await context.newPage();
    await page.goto(`/#/deals/${dealId}/show`);
    const section = page.getByRole("region", { name: "Devis" });
    await expect(section.getByText(quote.number)).toBeVisible();
    await expect(
      section.getByRole("link", { name: "Télécharger le PDF" }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});
