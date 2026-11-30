// Server-side sanitizing of a received HTML body. The page that shows it never
// receives anything this module did not rebuild: a closed list of tags and
// attributes, no script of any kind, no style sheet, no remote request unless
// the reader asked for the images of this one message.
//
// Library: sanitize-html (MIT), pinned in server/package.json. The allowlist
// below is ours; the library only parses and re-serializes.

import sanitizeHtml from "sanitize-html";

const ALLOWED_TAGS = [
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "caption",
  "center",
  "cite",
  "code",
  "col",
  "colgroup",
  "dd",
  "del",
  "div",
  "dl",
  "dt",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "ins",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
];

/** Tags whose content is dropped with the tag (the library keeps the text of other removed tags). */
const DROP_WITH_CONTENT = [
  "script",
  "style",
  "textarea",
  "option",
  "noscript",
  "svg",
  "math",
  "template",
  "title",
  "head",
  "iframe",
  "object",
  "embed",
  "form",
  "select",
  "button",
  "audio",
  "video",
  "canvas",
  "applet",
  "frameset",
  "noframes",
];

/** Class of the stand-in shown for a blocked image; the page styles it. */
export const BLOCKED_IMAGE_CLASS = "mail-blocked-image";

const SAFE_LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);
const INLINE_IMAGE =
  /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
/** Inline (data:) images above this size are not kept. */
const MAX_INLINE_IMAGE_CHARS = 1_400_000;

const COLOR = /^(?:#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d\s,.%/]+\))$/i;
const LENGTH = /^(?:auto|0|-?\d{1,4}(?:\.\d{1,3})?(?:px|em|rem|%|pt)?)$/i;
const LENGTHS = /^(?:-?\d{1,4}(?:\.\d{1,3})?(?:px|em|rem|%|pt)?\s*){1,4}$/i;
const KEYWORD = (...words: string[]) =>
  new RegExp(`^(?:${words.join("|")})$`, "i");
const FONT_FAMILY = /^[\w\s,'"-]{1,120}$/;

// Each property has its own closed value pattern: no `url(`, no `expression`,
// no escape, no comment can match any of them.
const ALLOWED_STYLES = {
  "*": {
    color: [COLOR],
    "background-color": [COLOR],
    "font-size": [LENGTH],
    "font-weight": [KEYWORD("normal", "bold", "bolder", "lighter", "[1-9]00")],
    "font-style": [KEYWORD("normal", "italic", "oblique")],
    "font-family": [FONT_FAMILY],
    "text-align": [KEYWORD("left", "right", "center", "justify")],
    "text-decoration": [KEYWORD("none", "underline", "line-through")],
    "line-height": [LENGTH],
    width: [LENGTH],
    height: [LENGTH],
    "max-width": [LENGTH],
    margin: [LENGTHS],
    padding: [LENGTHS],
    "border-collapse": [KEYWORD("collapse", "separate")],
    "vertical-align": [KEYWORD("top", "middle", "bottom", "baseline")],
  },
};

const DIMENSION = /^\d{1,4}%?$/;

export type SanitizeOptions = {
  /** Keep `https:` images (this message only). Default: replace them by a marker. */
  allowRemoteImages?: boolean;
  /** Content-id → `data:` URI of an inline attachment the server already holds. */
  inlineImages?: ReadonlyMap<string, string>;
};

export type SanitizeResult = {
  html: string;
  /** Images replaced by a marker (or that would be, when shown). */
  remoteImages: number;
  /** Images that stayed remote and will load. */
  shownImages: number;
};

const cidOf = (src: string): string =>
  decodeCid(src.slice(4).trim().replace(/^<|>$/g, ""));
function decodeCid(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The `cid:` references of a body, to fetch only the inline images it uses. */
export function referencedCids(html: string): Set<string> {
  const found = new Set<string>();
  for (const m of html.matchAll(/cid:([^"'\s)>]+)/gi)) {
    found.add(cidOf(`cid:${m[1]}`));
  }
  return found;
}

export function sanitizeMessageHtml(
  dirty: string,
  options: SanitizeOptions = {},
): SanitizeResult {
  let remoteImages = 0;
  let shownImages = 0;

  const blocked = (alt: string) => {
    remoteImages += 1;
    return {
      tagName: "span",
      attribs: { class: BLOCKED_IMAGE_CLASS },
      text: alt === "" ? "Image" : alt.slice(0, 120),
    };
  };

  const html = sanitizeHtml(dirty, {
    allowedTags: ALLOWED_TAGS,
    nonTextTags: DROP_WITH_CONTENT,
    allowedAttributes: {
      a: ["href", "title", "rel", "target"],
      img: ["src", "alt", "title", "width", "height"],
      span: ["class"],
      table: ["width", "border", "cellpadding", "cellspacing", "align"],
      td: ["colspan", "rowspan", "align", "valign", "width", "height"],
      th: ["colspan", "rowspan", "align", "valign", "width", "height"],
      col: ["span", "width"],
      "*": ["style", "dir"],
    },
    allowedClasses: { span: [BLOCKED_IMAGE_CLASS] },
    allowedStyles: ALLOWED_STYLES,
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["data", "https"] },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
      a: (_tag, attribs) => {
        const out: Record<string, string> = {};
        const href = parseLink(attribs.href);
        if (href !== undefined) {
          out.href = href;
          // The real address, readable on hover, whatever the visible text says.
          out.title = href;
        }
        out.rel = "noopener noreferrer";
        out.target = "_blank";
        return { tagName: "a", attribs: out };
      },
      img: (_tag, attribs) => {
        const alt = typeof attribs.alt === "string" ? attribs.alt : "";
        const src = (attribs.src ?? "").trim();
        const out: Record<string, string> = { alt };
        for (const key of ["width", "height"] as const) {
          const v = attribs[key];
          if (v !== undefined && DIMENSION.test(v)) out[key] = v;
        }
        if (/^cid:/i.test(src)) {
          const inline = options.inlineImages?.get(cidOf(src));
          if (inline !== undefined)
            return { tagName: "img", attribs: { ...out, src: inline } };
          return blocked(alt);
        }
        if (INLINE_IMAGE.test(src) && src.length <= MAX_INLINE_IMAGE_CHARS) {
          return { tagName: "img", attribs: { ...out, src } };
        }
        if (/^https?:/i.test(src)) {
          const url = parseHttps(src);
          if (options.allowRemoteImages === true && url !== undefined) {
            shownImages += 1;
            return { tagName: "img", attribs: { ...out, src: url } };
          }
          return blocked(alt);
        }
        // Anything else (javascript:, file:, relative, empty): not an image we load.
        return {
          tagName: "span",
          attribs: { class: BLOCKED_IMAGE_CLASS },
          text: alt,
        };
      },
    },
  });
  return { html, remoteImages, shownImages };
}

function parseLink(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  try {
    const url = new URL(raw.trim());
    return SAFE_LINK_PROTOCOLS.has(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function parseHttps(raw: string): string | undefined {
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" &&
      url.username === "" &&
      url.password === ""
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

/** A plain-text body as safe HTML: escaped, line breaks kept. */
export function textToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<div style="white-space: pre-wrap">${escaped}</div>`;
}
