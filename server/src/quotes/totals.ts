// Quote arithmetic in integer cents. The discount applies per line; VAT is
// computed once per rate on the sum of the discounted lines (the French invoice rule).
export type LineInput = {
  quantity: number;
  unitPriceCents: number;
  vatRate: number;
  discountPercent: number;
};

export type Totals = {
  lineTotals: number[];
  vatByRate: { rate: number; baseCents: number; vatCents: number }[];
  totalHtCents: number;
  totalVatCents: number;
  totalTtcCents: number;
};

export const lineHt = (l: LineInput): number =>
  Math.round(l.quantity * l.unitPriceCents * (1 - l.discountPercent / 100));

export function computeTotals(lines: readonly LineInput[]): Totals {
  const lineTotals = lines.map(lineHt);
  const bases = new Map<number, number>();
  lines.forEach((l, i) =>
    bases.set(l.vatRate, (bases.get(l.vatRate) ?? 0) + lineTotals[i]!),
  );
  const vatByRate = [...bases.entries()]
    .sort(([a], [b]) => a - b)
    .map(([rate, baseCents]) => ({
      rate,
      baseCents,
      vatCents: Math.round((baseCents * rate) / 100),
    }));
  const totalHtCents = lineTotals.reduce((s, n) => s + n, 0);
  const totalVatCents = vatByRate.reduce((s, v) => s + v.vatCents, 0);
  return {
    lineTotals,
    vatByRate,
    totalHtCents,
    totalVatCents,
    totalTtcCents: totalHtCents + totalVatCents,
  };
}
