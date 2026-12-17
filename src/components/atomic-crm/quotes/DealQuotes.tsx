import { useCallback, useEffect, useState } from "react";
import { useNotify, useTranslate } from "ra-core";
import { Confirm } from "@/components/admin/confirm";
import { IconAction, IconActionLink } from "../misc/IconAction";
import {
  QUOTE_STATUSES,
  createQuotesApi,
  euros,
  pdfUrl,
  type Product,
  type Quote,
  type QuoteInput,
  type QuoteLine,
  type QuotesApi,
} from "./quotesApi";

const defaultApi = createQuotesApi();
const today = () => new Date().toISOString().slice(0, 10);
const blankLine = (): QuoteLine => ({
  label: "",
  quantity: 1,
  unitPriceCents: 0,
  vatRate: 20,
  discountPercent: 0,
});
const field =
  "h-10 rounded-md border border-border bg-background px-2 text-sm max-md:h-11";

/** The quotes of a deal, with the editor (lines from the catalogue or free) and the PDF link. */
/** Keys of the fields of a line the server would refuse (quantity > 0, price >= 0, discount 0-100). */
const lineErrors = (l: QuoteLine): string[] => {
  const errors: string[] = [];
  if (!Number.isFinite(l.quantity) || l.quantity <= 0) errors.push("quantity");
  if (!Number.isFinite(l.unitPriceCents) || l.unitPriceCents < 0)
    errors.push("unit_price");
  if (
    !Number.isFinite(l.discountPercent) ||
    l.discountPercent < 0 ||
    l.discountPercent > 100
  )
    errors.push("discount");
  return errors;
};

export const DealQuotes = ({
  dealId,
  api = defaultApi,
}: {
  dealId: number;
  api?: QuotesApi;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const [removing, setRemoving] = useState<Quote | null>(null);
  const [removePending, setRemovePending] = useState(false);
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [failed, setFailed] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [draft, setDraft] = useState<{ id?: number; input: QuoteInput } | null>(
    null,
  );

  const load = useCallback(() => {
    api
      .list(dealId)
      .then((list) => {
        setQuotes(list);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [api, dealId]);
  useEffect(load, [load]);
  useEffect(() => {
    api
      .products()
      .then(setProducts)
      .catch(() => setProducts([]));
  }, [api]);

  const patchLine = (i: number, change: Partial<QuoteLine>) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            input: {
              ...d.input,
              lines: d.input.lines.map((l, k) =>
                k === i ? { ...l, ...change } : l,
              ),
            },
          }
        : d,
    );
  const save = async () => {
    if (!draft) return;
    const lines = draft.input.lines.filter((l) => l.label.trim() !== "");
    if (lines.length === 0) return;
    if (lines.some((l) => lineErrors(l).length > 0)) {
      setShowErrors(true);
      return;
    }
    const input = { ...draft.input, lines };
    try {
      if (draft.id) await api.update(draft.id, input);
      else await api.create(input);
    } catch {
      notify("crm.quotes.save_error", { type: "error" });
      return;
    }
    setDraft(null);
    setShowErrors(false);
    load();
  };
  const remove = async () => {
    if (!removing) return;
    setRemovePending(true);
    try {
      await api.remove(removing.id);
      setRemoving(null);
      load();
    } catch {
      notify("crm.quotes.delete_error", { type: "error" });
      setRemoving(null);
    } finally {
      setRemovePending(false);
    }
  };
  const newProductFromLine = async (line: QuoteLine) => {
    if (line.label.trim() === "") return;
    const p = await api.addProduct({
      name: line.label.trim(),
      unitPriceCents: line.unitPriceCents,
      vatRate: line.vatRate,
    });
    setProducts((list) => [...list, p]);
  };

  return (
    <section
      aria-label={translate("crm.quotes.title")}
      className="flex flex-col gap-3 border-t border-border pt-5 max-md:[&_button]:min-h-[44px]"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold text-muted-foreground">
          {translate("crm.quotes.title")}
        </h2>
        <IconAction
          action="add"
          label={translate("crm.quotes.new")}
          onClick={() =>
            setDraft({
              input: {
                dealId,
                status: "draft",
                issuedOn: today(),
                validUntil: null,
                notes: null,
                lines: [blankLine()],
              },
            })
          }
        />
      </div>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {translate("crm.quotes.load_error")}
        </p>
      )}
      {quotes?.length === 0 && !draft && (
        <p className="text-sm text-muted-foreground">
          {translate("crm.quotes.empty")}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {quotes?.map((q) => (
          <li
            key={q.id}
            className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"
          >
            <span>
              <strong>{q.number}</strong> ·{" "}
              {translate(`crm.quotes.status.${q.status}`)} ·{" "}
              {euros(q.totals.totalTtcCents)} TTC
            </span>
            <span className="flex">
              <IconActionLink
                action="download"
                label={translate("crm.quotes.pdf")}
                href={pdfUrl(q.id)}
                target="_blank"
                rel="noreferrer"
              />
              <IconAction
                action="edit"
                label={translate("crm.quotes.edit")}
                onClick={() =>
                  setDraft({
                    id: q.id,
                    input: {
                      dealId,
                      status: q.status,
                      issuedOn: q.issuedOn,
                      validUntil: q.validUntil,
                      notes: q.notes,
                      lines: q.lines,
                    },
                  })
                }
              />
              <IconAction
                action="trash"
                tone="destructive"
                label={translate("crm.quotes.delete")}
                onClick={() => setRemoving(q)}
              />
            </span>
          </li>
        ))}
      </ul>

      <Confirm
        isOpen={removing !== null}
        loading={removePending}
        title="crm.quotes.delete_confirm_title"
        content={translate("crm.quotes.delete_confirm", {
          number: removing?.number ?? "",
          amount: euros(removing?.totals.totalTtcCents ?? 0),
        })}
        confirm="crm.quotes.delete_confirm_action"
        cancel="crm.quotes.cancel"
        confirmColor="warning"
        onClose={() => setRemoving(null)}
        onConfirm={() => void remove()}
      />

      {draft && (
        <form
          className="flex flex-col gap-3 rounded-md border border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1 text-xs">
              {translate("crm.quotes.fields.status")}
              <select
                className={field}
                value={draft.input.status}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    input: {
                      ...draft.input,
                      status: e.target.value as QuoteInput["status"],
                    },
                  })
                }
              >
                {QUOTE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {translate(`crm.quotes.status.${s}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {translate("crm.quotes.fields.issued_on")}
              <input
                type="date"
                className={field}
                value={draft.input.issuedOn}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    input: { ...draft.input, issuedOn: e.target.value },
                  })
                }
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {translate("crm.quotes.fields.valid_until")}
              <input
                type="date"
                className={field}
                value={draft.input.validUntil ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    input: {
                      ...draft.input,
                      validUntil: e.target.value || null,
                    },
                  })
                }
              />
            </label>
            {products.length > 0 && (
              <label className="flex flex-col gap-1 text-xs">
                {translate("crm.quotes.fields.product")}
                <select
                  className={field}
                  value=""
                  aria-label={translate("crm.quotes.add_product")}
                  onChange={(e) => {
                    const p = products.find(
                      (x) => x.id === Number(e.target.value),
                    );
                    if (!p) return;
                    setDraft({
                      ...draft,
                      input: {
                        ...draft.input,
                        lines: [
                          ...draft.input.lines.filter(
                            (l) => l.label.trim() !== "",
                          ),
                          {
                            productId: p.id,
                            label: p.name,
                            quantity: 1,
                            unitPriceCents: p.unitPriceCents,
                            vatRate: p.vatRate,
                            discountPercent: 0,
                          },
                        ],
                      },
                    });
                  }}
                >
                  <option value="" />
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {euros(p.unitPriceCents)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {draft.input.lines.map((l, i) => (
            <div
              key={i}
              className="flex flex-wrap items-end gap-2"
              data-testid="quote-line"
            >
              <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs">
                {translate("crm.quotes.fields.label")}
                <input
                  className={field}
                  value={l.label}
                  onChange={(e) => patchLine(i, { label: e.target.value })}
                />
              </label>
              <label className="flex w-20 flex-col gap-1 text-xs">
                {translate("crm.quotes.fields.quantity")}
                <input
                  type="number"
                  min="0"
                  step="any"
                  className={field}
                  value={l.quantity}
                  onChange={(e) =>
                    patchLine(i, { quantity: Number(e.target.value) })
                  }
                />
                {showErrors && lineErrors(l).includes("quantity") && (
                  <span role="alert" className="text-destructive">
                    {translate("crm.quotes.errors.quantity")}
                  </span>
                )}
              </label>
              <label className="flex w-28 flex-col gap-1 text-xs">
                {translate("crm.quotes.fields.unit_price")}
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className={field}
                  value={l.unitPriceCents / 100}
                  onChange={(e) =>
                    patchLine(i, {
                      unitPriceCents: Math.round(Number(e.target.value) * 100),
                    })
                  }
                />
                {showErrors && lineErrors(l).includes("unit_price") && (
                  <span role="alert" className="text-destructive">
                    {translate("crm.quotes.errors.unit_price")}
                  </span>
                )}
              </label>
              <label className="flex w-20 flex-col gap-1 text-xs">
                {translate("crm.quotes.fields.vat_rate")}
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  className={field}
                  value={l.vatRate}
                  onChange={(e) =>
                    patchLine(i, { vatRate: Number(e.target.value) })
                  }
                />
              </label>
              <label className="flex w-20 flex-col gap-1 text-xs">
                {translate("crm.quotes.fields.discount")}
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  className={field}
                  value={l.discountPercent}
                  onChange={(e) =>
                    patchLine(i, { discountPercent: Number(e.target.value) })
                  }
                />
                {showErrors && lineErrors(l).includes("discount") && (
                  <span role="alert" className="text-destructive">
                    {translate("crm.quotes.errors.discount")}
                  </span>
                )}
              </label>
              <IconAction
                action="save"
                label={translate("crm.quotes.save_product")}
                onClick={() => void newProductFromLine(l)}
              />
              <IconAction
                action="remove"
                label={translate("crm.quotes.remove_line")}
                disabled={draft.input.lines.length === 1}
                onClick={() =>
                  setDraft({
                    ...draft,
                    input: {
                      ...draft.input,
                      lines: draft.input.lines.filter((_, k) => k !== i),
                    },
                  })
                }
              />
            </div>
          ))}
          <div className="flex items-center justify-between">
            <IconAction
              action="add"
              label={translate("crm.quotes.add_line")}
              onClick={() =>
                setDraft({
                  ...draft,
                  input: {
                    ...draft.input,
                    lines: [...draft.input.lines, blankLine()],
                  },
                })
              }
            />
            <span className="flex gap-1">
              <IconAction
                action="cancel"
                label={translate("crm.quotes.cancel")}
                onClick={() => setDraft(null)}
              />
              <IconAction
                action="confirm"
                type="submit"
                label={translate("crm.quotes.save")}
              />
            </span>
          </div>
        </form>
      )}
    </section>
  );
};
