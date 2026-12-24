/** A message body cut into what the sender wrote now and the history it quotes. */
export type SplitBody = { body: string; quoted: string };

const HEADER_EN = /^on\b.+\bwrote:\s*$/i;
const HEADER_FR = /^le\b.+\ba écrit\s*:\s*$/i;
const ORIGINAL = /^-{2,}\s*(original message|message d'origine)\s*-{2,}\s*$/i;

const isHeader = (line: string): boolean =>
  HEADER_EN.test(line.trim()) ||
  HEADER_FR.test(line.trim()) ||
  ORIGINAL.test(line.trim());

const cut = (lines: string[], at: number): SplitBody => ({
  body: lines.slice(0, at).join("\n").trimEnd(),
  quoted: lines.slice(at).join("\n").trim(),
});

/** Splits a plain-text body at its attribution line or its trailing `>` block. */
export function splitTextQuote(text: string): SplitBody {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (isHeader(lines[i])) return cut(lines, i);
    // Mail clients wrap a long attribution over two lines.
    if (i + 1 < lines.length && isHeader(`${lines[i]} ${lines[i + 1]}`)) {
      if (/^(on|le)\b/i.test(lines[i].trim())) return cut(lines, i);
    }
  }
  let end = lines.length;
  while (end > 0 && lines[end - 1].trim() === "") end--;
  let start = end;
  while (start > 0 && lines[start - 1].trimStart().startsWith(">")) start--;
  return start < end ? cut(lines, start) : { body: text, quoted: "" };
}

/** Keep equal to `QUOTE_SELECTOR` in `server/src/mail/render/frameScript.ts`. */
export const QUOTE_SELECTOR =
  ".gmail_quote, blockquote[type=cite], .yahoo_quoted, #divRplyFwdMsg, blockquote";

/** Splits a sanitized HTML document at its first quote container (gmail_quote, blockquote). */
export function splitHtmlQuote(html: string): SplitBody {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const target = doc.body.querySelector(QUOTE_SELECTOR);
  if (!target) return { body: html, quoted: "" };
  const quoted: string[] = [];
  // Everything from the quote to the end of the body is history.
  for (let node: Element | null = target; node; node = node.parentElement) {
    if (node === doc.body) break;
    let next = node === target ? node : node.nextSibling;
    while (next) {
      const after: ChildNode | null = next.nextSibling;
      quoted.push(
        next.nodeType === 1
          ? (next as Element).outerHTML
          : (next.textContent ?? ""),
      );
      next.remove();
      next = after;
    }
  }
  return {
    body: doc.documentElement.outerHTML,
    quoted: quoted.join("").trim(),
  };
}
