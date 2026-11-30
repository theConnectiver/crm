// HTML allow-list for outgoing mail (ML5). The output is REBUILT by the
// `sanitize-html` parser (pinned version, linear time): only the tags and
// attributes below survive, text nodes are decoded then re-escaped once (so
// `&nbsp;` and `&amp;` round-trip), and every other tag is dropped (its text is
// kept, except for tags whose content is code, which goes with the tag).
//
// The reading side (ML3) has its own configuration; widening this list widens
// what the composer may send and needs its own review.

import sanitize from "sanitize-html";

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

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/y;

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

const OPTIONS: sanitize.IOptions = {
  allowedTags: [...ALLOWED_TAGS],
  allowedAttributes: { a: ["href", "rel"] },
  allowedClasses: { div: [SIGNATURE_CLASS] },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: {},
  allowProtocolRelative: false,
  nonTextTags: [...DROP_WITH_CONTENT, "option"],
  transformTags: {
    // A link keeps its target only when it passes `safeHref`, and then always
    // carries rel; a refused target leaves a bare <a>.
    a: (tagName, given) => {
      const href = safeHref(given.href ?? "");
      const attribs: Record<string, string> =
        href === null ? {} : { href, rel: "noopener noreferrer" };
      return { tagName, attribs };
    },
  },
};

/**
 * Most markup openers (`<`) read from one body. The parser is linear, but the
 * rebuilt tag stack of a body made of tens of thousands of nested tags is not,
 * so a body past the cap is cut there (an honest message has a few hundred).
 */
export const MAX_MARKUP_OPENERS = 10_000;

function capMarkup(input: string): string {
  let at = -1;
  for (let n = 0; n < MAX_MARKUP_OPENERS; n++) {
    at = input.indexOf("<", at + 1);
    if (at === -1) return input;
  }
  const next = input.indexOf("<", at + 1);
  return next === -1 ? input : input.slice(0, next);
}

/** The sanitized HTML: allow-listed tags rebuilt, all text escaped, balanced. */
export function sanitizeHtml(input: string): string {
  return sanitize(capMarkup(input), OPTIONS);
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
    if (end > i) {
      write(decodeEntities(sanitized.slice(i, end)).replace(/\u00a0/g, " "));
    }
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
