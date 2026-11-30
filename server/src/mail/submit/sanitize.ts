// HTML allow-list for outgoing mail (ML5). The output is REBUILT from parsed
// tokens, never filtered in place: only the tags and attributes below survive,
// every text node is escaped, every other tag is dropped (its text is kept,
// except for tags whose content is code, which goes with the tag).
//
// This is the minimal common list: ML3 (safe reading) reuses it and may widen
// it for display. Widening it here widens what the composer may send, so a
// change needs the same review on both sides.

/** Tags the composer may send. No `img`, `style`, form control or script. */
export const ALLOWED_TAGS: ReadonlySet<string> = new Set([
  "a",
  "b",
  "blockquote",
  "br",
  "code",
  "div",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "hr",
  "i",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "span",
  "strong",
  "u",
  "ul",
]);

const VOID_TAGS: ReadonlySet<string> = new Set(["br", "hr"]);

/** Tags whose whole content (not only the tag) is dropped. */
const DROP_WITH_CONTENT: ReadonlySet<string> = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "noscript",
  "template",
  "svg",
  "math",
  "head",
  "title",
  "textarea",
  "xmp",
]);

/** Class of the signature block; the only class value a tag may keep. */
export const SIGNATURE_CLASS = "crm-signature";

const MAX_DEPTH = 50;
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/y;
const ATTRIBUTE =
  /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  colon: ":",
  tab: "\t",
  newline: "\n",
};

/** Decode the entities an attacker may use to hide a URL scheme. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);?/gi, (whole, body) => {
    const name = String(body);
    if (name[0] === "#") {
      const code =
        name[1] === "x" || name[1] === "X"
          ? Number.parseInt(name.slice(2), 16)
          : Number.parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    }
    return NAMED[name.toLowerCase()] ?? whole;
  });
}

export const escapeText = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const escapeAttribute = (text: string): string =>
  escapeText(text).replace(/"/g, "&quot;");

/** A link target the composer keeps: http, https or mailto, nothing else. */
function safeHref(raw: string): string | null {
  const decoded = decodeEntities(raw);
  // Browsers ignore control characters and spaces inside a scheme.
  const probe = [...decoded]
    .filter((c) => {
      const code = c.codePointAt(0)!;
      return code > 0x20 && (code < 0x7f || code > 0x9f);
    })
    .join("");
  if (!/^(https?:|mailto:)/i.test(probe)) return null;
  return probe.length > 2000 ? null : decoded.trim();
}

function keptAttributes(tag: string, rawAttributes: string): string {
  let out = "";
  let hasHref = false;
  for (const match of rawAttributes.matchAll(ATTRIBUTE)) {
    const name = (match[1] ?? "").toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    if (tag === "a" && name === "href" && !hasHref) {
      const href = safeHref(value);
      if (href !== null) {
        hasHref = true;
        out += ` href="${escapeAttribute(href)}"`;
      }
    } else if (
      tag === "div" &&
      name === "class" &&
      value.trim() === SIGNATURE_CLASS
    ) {
      out += ` class="${SIGNATURE_CLASS}"`;
    }
  }
  return tag === "a" && hasHref ? `${out} rel="noopener noreferrer"` : out;
}

/** The sanitized HTML: allow-listed tags rebuilt, all text escaped, balanced. */
export function sanitizeHtml(input: string): string {
  let out = "";
  const open: string[] = [];
  let i = 0;
  while (i < input.length) {
    const lt = input.indexOf("<", i);
    if (lt === -1) {
      out += escapeText(input.slice(i));
      break;
    }
    out += escapeText(input.slice(i, lt));
    i = lt;
    if (input.startsWith("<!--", i)) {
      const end = input.indexOf("-->", i + 4);
      i = end === -1 ? input.length : end + 3;
      continue;
    }
    if (input[i + 1] === "!" || input[i + 1] === "?") {
      const end = input.indexOf(">", i);
      i = end === -1 ? input.length : end + 1;
      continue;
    }
    TAG.lastIndex = i;
    const match = TAG.exec(input);
    if (!match) {
      out += "&lt;";
      i += 1;
      continue;
    }
    i += match[0].length;
    const closing = match[1] === "/";
    const tag = (match[2] ?? "").toLowerCase();
    if (DROP_WITH_CONTENT.has(tag)) {
      if (!closing) {
        const rest = input.slice(i);
        const end = new RegExp(`</${tag}\\s*>`, "i").exec(rest);
        i = end ? i + end.index + end[0].length : input.length;
      }
      continue;
    }
    if (!ALLOWED_TAGS.has(tag)) continue;
    if (closing) {
      const at = open.lastIndexOf(tag);
      if (at === -1) continue;
      while (open.length > at) out += `</${open.pop()}>`;
      continue;
    }
    if (open.length >= MAX_DEPTH) continue;
    out += `<${tag}${keptAttributes(tag, match[3] ?? "")}>`;
    if (!VOID_TAGS.has(tag)) open.push(tag);
  }
  while (open.length > 0) out += `</${open.pop()}>`;
  return out;
}

/** Plain text as HTML: escaped, line breaks kept. */
export function textToHtml(text: string): string {
  return escapeText(text).replace(/\r\n?/g, "\n").split("\n").join("<br>");
}

/**
 * The text alternative of sanitized HTML (so the message always carries one):
 * blocks become lines, list items "- ", quotes "> ", links "text (url)".
 */
export function htmlToText(sanitized: string): string {
  const lines: string[] = [];
  let line = "";
  let quote = 0;
  let href: string | null = null;
  let linkText = "";
  const flush = (force = false) => {
    if (line !== "" || force) lines.push(`${"> ".repeat(quote)}${line}`);
    line = "";
  };
  const write = (text: string) => {
    if (href !== null) linkText += text;
    line += text;
  };
  let i = 0;
  while (i < sanitized.length) {
    const lt = sanitized.indexOf("<", i);
    const end = lt === -1 ? sanitized.length : lt;
    if (end > i) write(decodeEntities(sanitized.slice(i, end)));
    if (lt === -1) break;
    TAG.lastIndex = lt;
    const match = TAG.exec(sanitized);
    if (!match) {
      i = lt + 1;
      continue;
    }
    i = lt + match[0].length;
    const closing = match[1] === "/";
    const tag = (match[2] ?? "").toLowerCase();
    if (tag === "br") flush(true);
    else if (tag === "hr") {
      flush();
      line = "---";
      flush();
    } else if (tag === "blockquote") {
      flush();
      quote = Math.max(0, quote + (closing ? -1 : 1));
    } else if (tag === "li" && !closing) {
      flush();
      line = "- ";
    } else if (tag === "a") {
      if (!closing) {
        const target = /href="([^"]*)"/.exec(match[3] ?? "");
        href = target ? decodeEntities(target[1] ?? "") : null;
        linkText = "";
      } else if (href !== null) {
        if (href !== linkText && href !== `mailto:${linkText}`) {
          line += ` (${href})`;
        }
        href = null;
      }
    } else if (
      closing &&
      ["p", "div", "li", "h1", "h2", "h3", "h4", "pre", "ul", "ol"].includes(
        tag,
      )
    ) {
      flush();
    }
  }
  flush();
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The signature block, once: nothing is added when the body already holds it. */
export function withSignature(html: string, signatureHtml: string): string {
  if (signatureHtml.trim() === "") return html;
  if (html.includes(`class="${SIGNATURE_CLASS}"`)) return html;
  return `${html}<div class="${SIGNATURE_CLASS}">-- <br>${sanitizeHtml(signatureHtml)}</div>`;
}
