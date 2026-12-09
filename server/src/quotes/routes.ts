// Quotes and products catalogue (CRM-5). Amounts are integer cents. A quote
// belongs to a deal; the PDF is generated here, without any outside service.
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import { renderQuotePdf } from "./pdf.ts";
import { computeTotals, type Totals } from "./totals.ts";

const STATUSES = ["draft", "sent", "accepted", "refused"] as const;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const productBody = z
  .object({
    name: z.string().trim().min(1).max(200),
    unitPriceCents: z.number().int().min(0).max(1_000_000_000),
    vatRate: z.number().min(0).max(100).default(20),
  })
  .strict();
const productOut = z.object({
  id: z.number().int(),
  name: z.string(),
  unitPriceCents: z.number().int(),
  vatRate: z.number(),
});

const lineIn = z
  .object({
    productId: z.number().int().positive().nullable().optional(),
    label: z.string().trim().min(1).max(300),
    quantity: z.number().positive().max(1_000_000),
    unitPriceCents: z.number().int().min(0).max(1_000_000_000),
    vatRate: z.number().min(0).max(100),
    discountPercent: z.number().min(0).max(100).default(0),
  })
  .strict();
const quoteFields = {
  status: z.enum(STATUSES),
  issuedOn: date,
  validUntil: date.nullable(),
  notes: z.string().max(2000).nullable(),
  lines: z.array(lineIn).min(1).max(100),
};
const createBody = z
  .object({
    dealId: z.number().int().positive(),
    ...quoteFields,
    status: quoteFields.status.default("draft"),
    validUntil: quoteFields.validUntil.default(null),
    notes: quoteFields.notes.default(null),
  })
  .strict();
const patchBody = z.object(quoteFields).partial().strict();

const totalsOut = z.object({
  lineTotals: z.array(z.number().int()),
  vatByRate: z.array(
    z.object({
      rate: z.number(),
      baseCents: z.number().int(),
      vatCents: z.number().int(),
    }),
  ),
  totalHtCents: z.number().int(),
  totalVatCents: z.number().int(),
  totalTtcCents: z.number().int(),
});
const quoteOut = z.object({
  id: z.number().int(),
  dealId: z.number().int(),
  number: z.string(),
  status: z.enum(STATUSES),
  issuedOn: z.string(),
  validUntil: z.string().nullable(),
  notes: z.string().nullable(),
  lines: z.array(lineIn.extend({ id: z.number().int() })),
  totals: totalsOut,
});
type QuoteOut = z.infer<typeof quoteOut>;

type QuoteRow = {
  id: number;
  deal_id: number;
  number: string;
  status: (typeof STATUSES)[number];
  issued_on: string;
  valid_until: string | null;
  notes: string | null;
};
type LineRow = {
  id: number;
  product_id: number | null;
  label: string;
  quantity: number;
  unit_price_cents: number;
  vat_rate: number;
  discount_percent: number;
};

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
};
const idParam = z.object({ id: z.coerce.number().int().positive() });

export type QuoteView = QuoteOut & { dealName: string };

export function loadQuote(db: Db, id: number): QuoteView {
  const q = db
    .prepare(
      `select q.*, d.name as deal_name from quotes q join deals d on d.id = q.deal_id where q.id = ?`,
    )
    .get(id) as (QuoteRow & { deal_name: string }) | undefined;
  if (!q) throw new HttpError(404, "Quote not found.");
  const rows = db
    .prepare("select * from quote_lines where quote_id = ? order by position")
    .all(id) as LineRow[];
  const lines = rows.map((l) => ({
    id: l.id,
    productId: l.product_id,
    label: l.label,
    quantity: l.quantity,
    unitPriceCents: l.unit_price_cents,
    vatRate: l.vat_rate,
    discountPercent: l.discount_percent,
  }));
  const totals: Totals = computeTotals(lines);
  return {
    id: q.id,
    dealId: q.deal_id,
    number: q.number,
    status: q.status,
    issuedOn: q.issued_on,
    validUntil: q.valid_until,
    notes: q.notes,
    lines,
    totals,
    dealName: q.deal_name,
  };
}

const publicQuote = ({ dealName: _d, ...rest }: QuoteView): QuoteOut => rest;

export async function quoteRoutes(
  app: FastifyInstance,
  {
    db,
    actorOf = () => null,
    now = Date.now,
  }: {
    db: Db;
    actorOf?: (request: FastifyRequest) => string | null;
    now?: () => number;
  },
): Promise<void> {
  applyPolicy(app, "session-or-oauth");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["quotes"];

  const writeLines = (quoteId: number, lines: z.infer<typeof lineIn>[]) => {
    db.prepare("delete from quote_lines where quote_id = ?").run(quoteId);
    const ins = db.prepare(
      `insert into quote_lines
         (quote_id, position, product_id, label, quantity, unit_price_cents, vat_rate, discount_percent)
       values (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    lines.forEach((l, i) => {
      if (l.productId != null) {
        const known = db
          .prepare("select 1 from products where id = ?")
          .get(l.productId);
        if (!known) throw new HttpError(400, "Unknown product.");
      }
      ins.run(
        quoteId,
        i,
        l.productId ?? null,
        l.label,
        l.quantity,
        l.unitPriceCents,
        l.vatRate,
        l.discountPercent,
      );
    });
  };

  // Products catalogue.
  r.get(
    "/api/products",
    {
      schema: {
        tags,
        summary: "List the products catalogue (name, unit price, VAT rate)",
        response: { 200: z.array(productOut), ...errors },
      },
    },
    async () =>
      (
        db
          .prepare(
            "select id, name, unit_price_cents, vat_rate from products order by name collate nocase",
          )
          .all() as {
          id: number;
          name: string;
          unit_price_cents: number;
          vat_rate: number;
        }[]
      ).map((p) => ({
        id: p.id,
        name: p.name,
        unitPriceCents: p.unit_price_cents,
        vatRate: p.vat_rate,
      })),
  );

  r.post(
    "/api/products",
    {
      schema: {
        tags,
        summary: "Add a product to the catalogue",
        body: productBody,
        response: { 201: productOut, ...errors },
      },
    },
    async (request, reply) => {
      const b = request.body;
      const id = db.transaction(() => {
        const created = Number(
          db
            .prepare(
              "insert into products (name, unit_price_cents, vat_rate, created_at) values (?, ?, ?, ?)",
            )
            .run(b.name, b.unitPriceCents, b.vatRate, now()).lastInsertRowid,
        );
        writeAudit(db, {
          actor: actorOf(request),
          action: "create",
          entity: "products",
          recordId: created,
          after: b,
        });
        return created;
      })();
      return reply.code(201).send({ id, ...b });
    },
  );

  r.put(
    "/api/products/:id",
    {
      schema: {
        tags,
        summary:
          "Replace a catalogue product. Quote lines keep their own copy of the price",
        params: idParam,
        body: productBody,
        response: { 200: productOut, ...errors },
      },
    },
    async (request) => {
      const b = request.body;
      const { id } = request.params;
      db.transaction(() => {
        const changed = db
          .prepare(
            "update products set name = ?, unit_price_cents = ?, vat_rate = ? where id = ?",
          )
          .run(b.name, b.unitPriceCents, b.vatRate, id).changes;
        if (changed === 0) throw new HttpError(404, "Product not found.");
        writeAudit(db, {
          actor: actorOf(request),
          action: "update",
          entity: "products",
          recordId: id,
          after: b,
        });
      })();
      return { id, ...b };
    },
  );

  r.delete(
    "/api/products/:id",
    {
      schema: {
        tags,
        summary:
          "Remove a product from the catalogue (existing quote lines are kept)",
        params: idParam,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      db.transaction(() => {
        const changed = db
          .prepare("delete from products where id = ?")
          .run(id).changes;
        if (changed === 0) throw new HttpError(404, "Product not found.");
        writeAudit(db, {
          actor: actorOf(request),
          action: "delete",
          entity: "products",
          recordId: id,
        });
      })();
      return reply.code(204).send(null);
    },
  );

  // Quotes.
  r.get(
    "/api/quotes",
    {
      schema: {
        tags,
        summary: "List quotes, newest first; dealId limits them to one deal",
        querystring: z.object({
          dealId: z.coerce.number().int().positive().optional(),
        }),
        response: { 200: z.array(quoteOut), ...errors },
      },
    },
    async (request) => {
      const { dealId } = request.query;
      const ids = (
        dealId === undefined
          ? db.prepare("select id from quotes order by id desc limit 500").all()
          : db
              .prepare(
                "select id from quotes where deal_id = ? order by id desc",
              )
              .all(dealId)
      ) as { id: number }[];
      return ids.map((x) => publicQuote(loadQuote(db, x.id)));
    },
  );

  r.get(
    "/api/quotes/:id",
    {
      schema: {
        tags,
        summary: "One quote with its lines and totals (HT, VAT by rate, TTC)",
        params: idParam,
        response: { 200: quoteOut, ...errors },
      },
    },
    async (request) => publicQuote(loadQuote(db, request.params.id)),
  );

  r.post(
    "/api/quotes",
    {
      schema: {
        tags,
        summary:
          "Create a quote on a deal. The number (DEV-year-sequence) is assigned here",
        body: createBody,
        response: { 201: quoteOut, ...errors },
      },
    },
    async (request, reply) => {
      const b = request.body;
      const id = db.transaction(() => {
        if (!db.prepare("select 1 from deals where id = ?").get(b.dealId)) {
          throw new HttpError(400, "Unknown deal.");
        }
        const created = Number(
          db
            .prepare(
              `insert into quotes (deal_id, status, issued_on, valid_until, notes, created_at)
               values (?, ?, ?, ?, ?, ?)`,
            )
            .run(b.dealId, b.status, b.issuedOn, b.validUntil, b.notes, now())
            .lastInsertRowid,
        );
        db.prepare("update quotes set number = ? where id = ?").run(
          `DEV-${b.issuedOn.slice(0, 4)}-${String(created).padStart(4, "0")}`,
          created,
        );
        writeLines(created, b.lines);
        writeAudit(db, {
          actor: actorOf(request),
          action: "create",
          entity: "quotes",
          recordId: created,
          after: publicQuote(loadQuote(db, created)),
        });
        return created;
      })();
      return reply.code(201).send(publicQuote(loadQuote(db, id)));
    },
  );

  r.patch(
    "/api/quotes/:id",
    {
      schema: {
        tags,
        summary: "Update a quote; sending lines replaces them all",
        params: idParam,
        body: patchBody,
        response: { 200: quoteOut, ...errors },
      },
    },
    async (request) => {
      const { id } = request.params;
      const b = request.body;
      db.transaction(() => {
        const before = publicQuote(loadQuote(db, id));
        db.prepare(
          `update quotes set status = ?, issued_on = ?, valid_until = ?, notes = ? where id = ?`,
        ).run(
          b.status ?? before.status,
          b.issuedOn ?? before.issuedOn,
          b.validUntil === undefined ? before.validUntil : b.validUntil,
          b.notes === undefined ? before.notes : b.notes,
          id,
        );
        if (b.lines) writeLines(id, b.lines);
        writeAudit(db, {
          actor: actorOf(request),
          action: "update",
          entity: "quotes",
          recordId: id,
          before,
          after: publicQuote(loadQuote(db, id)),
        });
      })();
      return publicQuote(loadQuote(db, id));
    },
  );

  r.delete(
    "/api/quotes/:id",
    {
      schema: {
        tags,
        summary: "Delete a quote",
        params: idParam,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      db.transaction(() => {
        const before = publicQuote(loadQuote(db, id));
        db.prepare("delete from quotes where id = ?").run(id);
        writeAudit(db, {
          actor: actorOf(request),
          action: "delete",
          entity: "quotes",
          recordId: id,
          before,
        });
      })();
      return reply.code(204).send(null);
    },
  );

  r.get(
    "/api/quotes/:id/pdf",
    {
      schema: {
        tags,
        summary: "The quote as a PDF document",
        params: idParam,
        response: {
          404: errorBodySchema,
          401: errorBodySchema,
          403: errorBodySchema,
        },
      },
    },
    async (request, reply) => {
      const q = loadQuote(db, request.params.id);
      const pdf = renderQuotePdf({
        number: q.number,
        issuedOn: q.issuedOn,
        validUntil: q.validUntil,
        dealName: q.dealName,
        notes: q.notes,
        totals: q.totals,
        lines: q.lines.map((l, i) => ({
          ...l,
          totalCents: q.totals.lineTotals[i]!,
        })),
      });
      return reply
        .header("content-type", "application/pdf")
        .header("content-disposition", `inline; filename="${q.number}.pdf"`)
        .send(pdf as never);
    },
  );
}
