import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { computeTotals } from "../src/quotes/totals.ts";
import { makeBareApp } from "./helpers.ts";

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup() {
  const { app, db } = await makeBareApp(
    {},
    { requestsPerMinute: 100_000, authFailuresPerMinute: 100_000 },
  );
  current = { app, db };
  const email = "camille.martin@exemple.fr";
  db.prepare(
    "insert into users (stalwart_account_id, email, role, created_at) values ('acc-1', ?, 'user', 0)",
  ).run(email);
  const token = app.sessions.create({ subject: "acc-1", email });
  const headers = {
    cookie: `${SESSION_COOKIE}=${token}`,
    "sec-fetch-site": "same-origin",
  } as Record<string, string>;
  const dealId = Number(
    db
      .prepare(
        "insert into deals (name, stage) values ('Contrat Martin', 'opportunity')",
      )
      .run().lastInsertRowid,
  );
  return { app, db, headers, dealId };
}

// 2 x 100,00 EUR with 10 % off at 20 % VAT, then 1 x 50,00 EUR at 5,5 % VAT.
const lines = [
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
];

describe("quote totals", () => {
  it("applies the per-line discount and sums VAT per rate (fixture)", () => {
    const t = computeTotals(lines);
    expect(t.lineTotals).toEqual([18000, 5000]);
    expect(t.totalHtCents).toBe(23000);
    expect(t.vatByRate).toEqual([
      { rate: 5.5, baseCents: 5000, vatCents: 275 },
      { rate: 20, baseCents: 18000, vatCents: 3600 },
    ]);
    expect(t.totalVatCents).toBe(3875);
    expect(t.totalTtcCents).toBe(26875);
  });
});

describe("quotes API", () => {
  it("creates a quote on a deal, returns totals, lists it by deal, and serves a PDF with each line", async () => {
    const { app, headers, dealId } = await setup();
    const created = await app.inject({
      method: "POST",
      url: "/api/quotes",
      headers,
      payload: { dealId, issuedOn: "2026-03-01", lines },
    });
    expect(created.statusCode).toBe(201);
    const quote = created.json();
    expect(quote.number).toMatch(/^DEV-2026-\d{4}$/);
    expect(quote.totals.totalTtcCents).toBe(26875);

    const byDeal = await app.inject({
      method: "GET",
      url: `/api/quotes?dealId=${dealId}`,
      headers,
    });
    expect(byDeal.json().map((q: { id: number }) => q.id)).toEqual([quote.id]);

    const pdf = await app.inject({
      method: "GET",
      url: `/api/quotes/${quote.id}/pdf`,
      headers,
    });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    const text = pdf.rawPayload.toString("latin1");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("Prestation de conseil");
    expect(text).toContain("Formation \xe9quipe");
    expect(text).toContain(quote.number);
    expect(text).toContain("268,75 \x80");
  });

  it("replaces lines on patch and recomputes totals", async () => {
    const { app, headers, dealId } = await setup();
    const { id } = (
      await app.inject({
        method: "POST",
        url: "/api/quotes",
        headers,
        payload: { dealId, issuedOn: "2026-03-01", lines },
      })
    ).json();
    const patched = await app.inject({
      method: "PATCH",
      url: `/api/quotes/${id}`,
      headers,
      payload: { status: "sent", lines: [lines[1]] },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().status).toBe("sent");
    expect(patched.json().totals.totalTtcCents).toBe(5275);
  });

  it("reuses a catalogue product and rejects a quote on an unknown deal", async () => {
    const { app, headers, dealId } = await setup();
    const product = (
      await app.inject({
        method: "POST",
        url: "/api/products",
        headers,
        payload: { name: "Audit", unitPriceCents: 90000, vatRate: 20 },
      })
    ).json();
    const list = await app.inject({
      method: "GET",
      url: "/api/products",
      headers,
    });
    expect(list.json()).toEqual([product]);

    const ok = await app.inject({
      method: "POST",
      url: "/api/quotes",
      headers,
      payload: {
        dealId,
        issuedOn: "2026-03-01",
        lines: [
          {
            productId: product.id,
            label: product.name,
            quantity: 1,
            unitPriceCents: product.unitPriceCents,
            vatRate: product.vatRate,
          },
        ],
      },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().totals.totalTtcCents).toBe(108000);

    const bad = await app.inject({
      method: "POST",
      url: "/api/quotes",
      headers,
      payload: { dealId: dealId + 99, issuedOn: "2026-03-01", lines },
    });
    expect(bad.statusCode).toBe(400);
  });

  it.each([
    ["quantity", 0],
    ["quantity", -3],
    ["unitPriceCents", -1],
    ["discountPercent", -5],
    ["discountPercent", 101],
  ])(
    "rejects %s = %s with a 400 and a translatable code",
    async (field, value) => {
      const { app, headers, dealId } = await setup();
      const res = await app.inject({
        method: "POST",
        url: "/api/quotes",
        headers,
        payload: {
          dealId,
          issuedOn: "2026-03-01",
          lines: [{ ...lines[0], [field]: value }],
        },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe("quote_line_invalid");
    },
  );

  it("refuses an anonymous caller", async () => {
    const { app } = await setup();
    const res = await app.inject({ method: "GET", url: "/api/quotes" });
    expect(res.statusCode).toBe(401);
  });
});
