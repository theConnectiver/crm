export type QuotedSplit = { fresh: string; quoted: string };

const MARKUP =
  /^\s*<(?:!doctype|html|head|body|div|p|table|span|meta|style)\b/i;
const QUOTE_LINE = /^\s*>/;
const ATTRIBUTION = /^\s*(?:le|on)\s.{0,250}?(?:a écrit|wrote)\s*:\s*$/i;
const SEPARATOR =
  /^\s*-{2,}\s*(?:original message|message d'origine|message transféré|forwarded message)\s*-{2,}\s*$/i;
const HEADER_FROM = /^\s*(?:de|from)\s*:\s*\S/i;
const HEADER_NEXT = /^\s*(?:envoyé|sent|date)\s*:/i;

const startsQuote = (lines: string[], index: number): boolean => {
  const line = lines[index];
  return (
    QUOTE_LINE.test(line) ||
    SEPARATOR.test(line) ||
    ATTRIBUTION.test(line) ||
    // Clients wrap the attribution over two lines ("... <julie@x.fr>" then "a écrit :").
    ATTRIBUTION.test(`${line} ${lines[index + 1] ?? ""}`) ||
    (HEADER_FROM.test(line) &&
      lines.slice(index + 1, index + 4).some((next) => HEADER_NEXT.test(next)))
  );
};

/**
 * Splits a plain-text mail body into what the sender just wrote and the quoted
 * history that follows ("Le ... a écrit :", "> ...", "-- Message d'origine --",
 * an Outlook "De : / Envoyé :" block). A body that is really markup (an HTML-only
 * message whose text part is the HTML) yields nothing: "Voir l'original" shows it.
 */
export const splitQuoted = (text: string): QuotedSplit => {
  const normalized = text.replace(/\r\n?/g, "\n");
  if (MARKUP.test(normalized)) return { fresh: "", quoted: "" };
  const lines = normalized.split("\n");
  const start = lines.findIndex((_, index) => startsQuote(lines, index));
  if (start === -1) return { fresh: normalized.trim(), quoted: "" };
  return {
    fresh: lines.slice(0, start).join("\n").trim(),
    quoted: lines.slice(start).join("\n").trim(),
  };
};
