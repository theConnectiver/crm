// Minimal hand-written PDF (no dependency, no outside call): one or more A4 pages,
// Helvetica, WinAnsi text so French accents and the euro sign print. Text is left
// uncompressed so the content stays inspectable.
import type { Totals } from "./totals.ts";

export type PdfQuote = {
  number: string;
  issuedOn: string;
  validUntil: string | null;
  dealName: string;
  notes: string | null;
  lines: {
    label: string;
    quantity: number;
    unitPriceCents: number;
    vatRate: number;
    discountPercent: number;
    totalCents: number;
  }[];
  totals: Totals;
};

const nf = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
/** 12345 -> "123,45 €" with plain spaces (the PDF font has no narrow no-break space). */
const NBSP = new RegExp("[\\u202f\\u00a0]", "g");
export const euros = (cents: number): string =>
  `${nf.format(cents / 100).replace(NBSP, " ")} \u20ac`;
const num = (n: number) => String(n).replace(".", ",");

/** WinAnsi bytes: Latin-1 as is, euro at 0x80, anything else becomes "?". */
function winAnsi(s: string): Buffer {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    out.push(c === 0x20ac ? 0x80 : c < 256 ? c : 0x3f);
  }
  return Buffer.from(out);
}
const esc = (s: string) =>
  winAnsi(s)
    .toString("latin1")
    .replace(/([\\()])/g, "\\$1");

type Op = {
  x: number;
  y: number;
  text: string;
  size: number;
  bold?: boolean;
  right?: boolean;
};

const PAGE_H = 842;
const clip = (s: string, n: number) =>
  s.length > n ? `${s.slice(0, n - 1)}.` : s;
const width = (text: string, size: number) => text.length * size * 0.5;

export function renderQuotePdf(q: PdfQuote): Buffer {
  const pages: Op[][] = [[]];
  let y = 790;
  const put = (op: Omit<Op, "y">, dy = 0) =>
    pages[pages.length - 1]!.push({ ...op, y: y - dy });
  const next = (h: number) => {
    y -= h;
    if (y < 80) {
      pages.push([]);
      y = 790;
    }
  };
  const columns = {
    label: 50,
    qty: 330,
    unit: 395,
    disc: 450,
    vat: 495,
    total: 545,
  };
  const header = () => {
    put({ x: columns.label, text: "Désignation", size: 9, bold: true });
    put({ x: columns.qty, text: "Qté", size: 9, bold: true, right: true });
    put({ x: columns.unit, text: "PU HT", size: 9, bold: true, right: true });
    put({ x: columns.disc, text: "Remise", size: 9, bold: true, right: true });
    put({ x: columns.vat, text: "TVA", size: 9, bold: true, right: true });
    put({
      x: columns.total,
      text: "Total HT",
      size: 9,
      bold: true,
      right: true,
    });
    next(18);
  };

  put({ x: 50, text: `Devis ${q.number}`, size: 20, bold: true });
  next(26);
  put({ x: 50, text: `Affaire : ${clip(q.dealName, 70)}`, size: 11 });
  next(15);
  put({
    x: 50,
    text: `Date : ${q.issuedOn}${q.validUntil ? `   Valable jusqu'au : ${q.validUntil}` : ""}`,
    size: 11,
  });
  next(30);
  header();
  for (const l of q.lines) {
    if (y < 100) {
      next(100);
      header();
    }
    put({ x: columns.label, text: clip(l.label, 48), size: 9 });
    put({ x: columns.qty, text: num(l.quantity), size: 9, right: true });
    put({
      x: columns.unit,
      text: euros(l.unitPriceCents),
      size: 9,
      right: true,
    });
    put({
      x: columns.disc,
      text: l.discountPercent ? `${num(l.discountPercent)} %` : "-",
      size: 9,
      right: true,
    });
    put({ x: columns.vat, text: `${num(l.vatRate)} %`, size: 9, right: true });
    put({ x: columns.total, text: euros(l.totalCents), size: 9, right: true });
    next(15);
  }
  next(10);
  const sum = (label: string, cents: number, bold = false) => {
    if (y < 90) next(100);
    put({ x: 440, text: label, size: 10, bold, right: true });
    put({ x: columns.total, text: euros(cents), size: 10, bold, right: true });
    next(15);
  };
  sum("Total HT", q.totals.totalHtCents);
  for (const v of q.totals.vatByRate) sum(`TVA ${num(v.rate)} %`, v.vatCents);
  sum("Total TTC", q.totals.totalTtcCents, true);
  if (q.notes) {
    next(15);
    for (const line of q.notes.split(/\r?\n/)) {
      if (y < 90) next(100);
      put({ x: 50, text: clip(line, 100), size: 9 });
      next(13);
    }
  }

  // Objects: 1 catalog, 2 pages, 3 regular, 4 bold, then page + content per page.
  const objs: Buffer[] = [];
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  objs.push(Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"));
  objs.push(
    Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`),
  );
  const font = (name: string) =>
    Buffer.from(
      `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`,
    );
  objs.push(font("Helvetica"), font("Helvetica-Bold"));
  pages.forEach((ops, i) => {
    const content = ops
      .map((o) => {
        const x = o.right ? o.x - width(o.text, o.size) : o.x;
        return `BT /${o.bold ? "F2" : "F1"} ${o.size} Tf ${x.toFixed(1)} ${o.y.toFixed(1)} Td (${esc(o.text)}) Tj ET`;
      })
      .join("\n");
    const stream = Buffer.from(content, "latin1");
    objs.push(
      Buffer.from(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
      ),
    );
    objs.push(
      Buffer.concat([
        Buffer.from(`<< /Length ${stream.length} >>\nstream\n`),
        stream,
        Buffer.from("\nendstream"),
      ]),
    );
  });

  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  const offsets: number[] = [];
  let pos = parts[0]!.length;
  objs.forEach((body, i) => {
    offsets.push(pos);
    const chunk = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      body,
      Buffer.from("\nendobj\n"),
    ]);
    parts.push(chunk);
    pos += chunk.length;
  });
  const xref =
    `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
    offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  parts.push(Buffer.from(xref));
  return Buffer.concat(parts);
}
