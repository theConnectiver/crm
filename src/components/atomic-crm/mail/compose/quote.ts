import type { Prefill } from "./composeApi";

export const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** `say(key, params)` returns the translated `crm.mail_compose.quote.<key>`. */
type Say = (key: string, params?: Record<string, unknown>) => string;

/** The date as the reader's locale writes it; empty when the server gave none. */
export const formatQuoteDate = (iso: string | null, locale: string): string => {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString(locale, { dateStyle: "long", timeStyle: "short" });
};

/**
 * Body of a reply or a forward: an empty line to write in, then the original
 * under its heading. The original is the server's sanitized HTML; the
 * heading's text is escaped here.
 */
export function quotedBody(prefill: Prefill, say: Say, locale: string): string {
  const author = prefill.quoteAuthor;
  const date = formatQuoteDate(prefill.quoteDate, locale);
  const lines =
    prefill.mode === "forward"
      ? [
          say("forward"),
          say("forward_from", { author }),
          ...(date ? [say("forward_date", { date })] : []),
        ]
      : [say("reply", { author, date })];
  const heading = `<p>${lines.map(escapeHtml).join("<br>")}</p>`;
  return `<p><br></p>${heading}<blockquote>${prefill.quoteHtml}</blockquote>`;
}
